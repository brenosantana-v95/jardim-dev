/* =========================================================================
 * PWA – casca do app: login, sessão, navegação, utilitários e telas gerais.
 * Veio de src/ui/app.html (app antigo). As telas continuam chamando
 * api(nome, args...); agora isso vira fetch para o Apps Script (js/api.js).
 * Regra: todo texto vindo do servidor entra via textContent (nunca innerHTML).
 * ========================================================================= */

// ---------------------------------------------------------------------------
// Utilitários de DOM
// ---------------------------------------------------------------------------

/** Cria elemento: el('button', { class: 'btn', onclick: fn }, 'Texto' | [filhos]) */
function el(tag, attrs, filhos) {
  var e = document.createElement(tag);
  Object.keys(attrs || {}).forEach(function (k) {
    var v = attrs[k];
    if (v === undefined || v === null || v === false) return;
    if (k.indexOf('on') === 0) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') e.setAttribute('style', v);
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  });
  (function anexar(lista) {
    [].concat(lista === undefined ? [] : lista).forEach(function (f) {
      if (f === null || f === undefined || f === false) return;
      if (Array.isArray(f)) return anexar(f);
      e.appendChild(typeof f === 'object' ? f : document.createTextNode(String(f)));
    });
  })(filhos);
  return e;
}

function limpar(no) { while (no.firstChild) no.removeChild(no.firstChild); return no; }
function $(id) { return document.getElementById(id); }

/**
 * Nomes dos perfis exibidos na tela. Os códigos internos (ADMIN, SECRETARIA)
 * NÃO mudam: estão gravados na lista de usuários e são usados nas permissões.
 */
var ROTULO_PERFIL = { ADMIN: 'Administrador(a)', SECRETARIA: 'Coordenador(a) Administrativo(a)' };
function rotuloPerfil(codigo) { return ROTULO_PERFIL[codigo] || codigo || ''; }

/** Sessão do usuário (vem da resposta do login): { usuario, ambiente, appNome, menus }. */
var SESSAO = null;

// ---------------------------------------------------------------------------
// Comunicação com o servidor (js/api.js)
// ---------------------------------------------------------------------------

var TEMPOS = [];
function registrarTempo(msg) {
  console.info('[tempo] ' + msg);
  TEMPOS.push({ em: Math.round(performance.now()), msg: msg });
  if (TEMPOS.length > 300) TEMPOS.shift();
}

var REDE = { emVoo: 0, ultimaOk: 0, erro: false };

var TRANSPORTE = JTApi.criarTransporte({
  url: CONFIG.execUrl,
  fetch: function (u, o) { return window.fetch(u, o); },
  armazenamento: window.sessionStorage,
  renovarSessao: function () { return LOGIN.renovar(); },
  aoPerderAcesso: function (e) { sair(e && e.codigo === 'NAO_AUTORIZADO' ? e.message : JTApi.MSG.SESSAO); },
  aoMedir: function (m) {
    registrarTempo(m.fns.join(',') + ': ' + m.ms + ' ms' + (m.msServidor !== undefined ? ' (servidor ' + m.msServidor + ' ms)' : ''));
  }
});

/** Transporte com contagem (para o indicador "Atualizando…" e para saber quando a tela ficou pronta). */
function chamarComContagem(fn, args) {
  REDE.emVoo++;
  TELA.emVoo++;
  var geracaoTela = TELA.geracao;
  mostrarEstadoDados();
  return TRANSPORTE.chamar(fn, args).then(function (d) {
    REDE.emVoo--; REDE.ultimaOk = Date.now(); REDE.erro = false;
    if (geracaoTela === TELA.geracao) TELA.emVoo--;
    mostrarEstadoDados();
    return d;
  }, function (e) {
    REDE.emVoo--;
    if (e && e.codigo === 'SEM_CONEXAO') REDE.erro = true;
    if (geracaoTela === TELA.geracao) TELA.emVoo--;
    mostrarEstadoDados();
    throw e;
  });
}

var CACHE = JTApi.criarCache({
  chamar: chamarComContagem,
  aoLer: function (k) { TELA.chaves[k] = 1; },
  aoMudar: function (k) { if (TELA.chaves[k]) agendarRedesenho(); },
  aoGravar: function () { agendarPrecarga(1500); }
});

/**
 * Chama uma função do servidor e devolve Promise com os dados (ou erro amigável).
 * Leituras saem do cache e se atualizam sozinhas; gravações limpam o cache.
 */
function api(nome) {
  return CACHE.api(nome, Array.prototype.slice.call(arguments, 1));
}

/** Mesma chamada, mas sempre buscando no servidor agora (botão Atualizar). */
function apiServidor(nome) {
  var args = Array.prototype.slice.call(arguments, 1);
  return JTApi.LEITURAS[nome] ? CACHE.buscarAgora(nome, args) : CACHE.api(nome, args);
}

/** Leituras que as telas fazem ao abrir, em lote e em segundo plano, logo após entrar e depois de gravar. */
var temporizadorPrecarga = null;
function agendarPrecarga(ms) {
  clearTimeout(temporizadorPrecarga);
  temporizadorPrecarga = setTimeout(precarregar, ms || 0);
}
function precarregar() {
  if (!SESSAO || !TRANSPORTE.temSessao()) return;
  var t0 = Date.now();
  var lista = JTPrecarga.chamadasPrecarga(SESSAO.usuario.perfil, hojeIso()).filter(function (x) { return !CACHE.tem(x.nome, x.args); });
  Promise.all(lista.map(function (x) {
    return CACHE.buscarAgora(x.nome, x.args).catch(function () { return null; });
  })).then(function () {
    if (lista.length) registrarTempo('pré-carga: ' + lista.length + ' leituras em ' + (Date.now() - t0) + ' ms');
  });
}

// Rede de segurança: qualquer erro não tratado na tela vira um aviso legível.
window.addEventListener('unhandledrejection', function (ev) {
  var e = ev.reason;
  console.error(e);
  if (e && e.codigo === 'SEM_SESSAO') return;
  avisar(e && e.message ? e.message : 'Algo deu errado nesta tela. Recarregue a página e tente de novo.', true);
});
window.addEventListener('error', function (ev) {
  console.error(ev.error || ev.message);
  avisar('Algo deu errado nesta tela. Recarregue a página e tente de novo; se repetir, avise o(a) administrador(a).', true);
});

var temporizadorAviso;
function avisar(msg, erro) {
  var a = $('aviso');
  a.textContent = msg;
  a.className = 'aviso mostrar' + (erro ? ' erro' : '');
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(function () { a.className = 'aviso'; }, erro ? 6000 : 3000);
}

function erroNaTela(container, e) {
  limpar(container).appendChild(el('div', { class: 'erros' }, e.message));
}

function formatarDataHora(iso) {
  if (!iso) return '';
  var m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(iso);
  if (!m) return iso;
  return m[3] + '/' + m[2] + '/' + m[1] + (m[4] ? ' ' + m[4] + ':' + m[5] : '');
}

// --- Datas (horário de Manaus, só com strings) ---
var DIAS_SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
function hojeIso() {
  var d = new Date(Date.now() - 4 * 3600000);
  return d.toISOString().slice(0, 10);
}
function somarDiasIso(iso, n) {
  var p = iso.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
}
function diaSemanaIso(iso) {
  var p = iso.split('-').map(Number);
  return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
}
function segundaDe(iso) { var ds = diaSemanaIso(iso); return somarDiasIso(iso, ds === 0 ? -6 : 1 - ds); }
function hora(iso) { return String(iso || '').slice(11, 16); }
function dataBr(iso) { var p = String(iso || '').slice(0, 10).split('-'); return p.length === 3 ? p[2] + '/' + p[1] : ''; }
function minutosEntre(ini, fim) {
  var a = /T(\d{2}):(\d{2})/.exec(ini || ''), b = /T(\d{2}):(\d{2})/.exec(fim || '');
  if (!a || !b) return 0;
  return (Number(b[1]) * 60 + Number(b[2])) - (Number(a[1]) * 60 + Number(a[2]));
}
function soDigitos(t) { return String(t || '').replace(/\D/g, ''); }
function telaEstreita() { return window.matchMedia('(max-width: 720px)').matches; }

// --- Arquivos ---
/** Lê um File como { nome, mime, base64 }. */
function lerArquivo(file) {
  return new Promise(function (ok, falha) {
    if (file.size > 10 * 1024 * 1024) return falha(new Error('Arquivo maior que 10 MB.'));
    var r = new FileReader();
    r.onload = function () { ok({ nome: file.name, mime: file.type, base64: String(r.result).split(',')[1] }); };
    r.onerror = function () { falha(new Error('Não foi possível ler o arquivo.')); };
    r.readAsDataURL(file);
  });
}

/** Reduz a foto no navegador (lado maior ≤ 1600 px, JPEG 0,8) antes de enviar (§7.5). */
function reduzirFoto(file) {
  return new Promise(function (ok, falha) {
    if (!/^image\//.test(file.type)) return falha(new Error('Escolha uma imagem (JPG ou PNG).'));
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      var escala = Math.min(1, 1600 / Math.max(img.width, img.height));
      var c = document.createElement('canvas');
      c.width = Math.round(img.width * escala);
      c.height = Math.round(img.height * escala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      var dataUrl = c.toDataURL('image/jpeg', 0.8);
      ok({ nome: 'foto.jpg', mime: 'image/jpeg', base64: dataUrl.split(',')[1], preview: dataUrl });
    };
    img.onerror = function () { falha(new Error('Não foi possível abrir a imagem.')); };
    img.src = url;
  });
}

/**
 * Abre um endereço numa aba nova. A aba é aberta já no clique (senão o navegador
 * bloqueia como pop-up, porque o endereço só chega depois da resposta do servidor).
 */
function abrirUrlDepois(promessaUrl) {
  var w = window.open('', '_blank');
  promessaUrl.then(function (url) {
    if (w && !w.closed) { w.opener = null; w.location.href = url; } else window.open(url, '_blank', 'noopener');
  }).catch(function (e) {
    if (w && !w.closed) w.close();
    avisar(e.message, true);
  });
}
function abrirUrl(url) { abrirUrlDepois(Promise.resolve(url)); }

/** Abre um arquivo do Drive (com auditoria de visualização). */
function abrirArquivo(entidade, id, campo) {
  abrirUrlDepois(api('apiArquivoAbrir', entidade, id, campo).then(function (r) { return r.url; }));
}

/**
 * Bloco de campos editáveis (sem <form>), a partir dos campos do schema.
 * contexto(): valores extras para visivelSe (ex.: vínculo vindo de outro bloco).
 * Retorna { no, valores(), atualizar() }.
 */
function blocoCampos(campos, registro, refs, contexto, somenteLeitura) {
  registro = registro || {};
  var no = el('div', { class: 'grade-campos' });
  var itens = [];
  var grupoAtual = null;
  var titulo = null;
  campos.filter(function (c) { return !c.sistema; }).forEach(function (c) {
    if (c.grupo && c.grupo !== grupoAtual) {
      grupoAtual = c.grupo;
      titulo = el('h3', { class: 'titulo-grupo' }, c.grupo);
      no.appendChild(titulo);
    }
    var w = campoDeFormulario(c, registro[c.chave], refs || {});
    if (c.tipo === 'texto_longo') w.classList.add('largo');
    if (somenteLeitura) Array.prototype.forEach.call(w.querySelectorAll('input,select,textarea'), function (i) { i.disabled = true; });
    itens.push({ c: c, w: w, titulo: c.grupo ? titulo : null });
    no.appendChild(w);
  });
  function valores() {
    var v = {};
    itens.forEach(function (it) {
      var inp = it.w.querySelector('[name="' + it.c.chave + '"]');
      if (inp) v[it.c.chave] = it.c.tipo === 'bool' ? inp.checked : inp.value;
    });
    return v;
  }
  function atualizar() {
    var v = Object.assign({}, registro, valores(), contexto ? contexto() : {});
    itens.forEach(function (it) {
      if (!it.c.visivelSe) return;
      it.w.hidden = !Object.keys(it.c.visivelSe).every(function (k) { return it.c.visivelSe[k].indexOf(String(v[k] || '')) >= 0; });
    });
    itens.forEach(function (it) {
      if (!it.titulo) return;
      it.titulo.hidden = itens.filter(function (x) { return x.titulo === it.titulo; }).every(function (x) { return x.w.hidden; });
    });
  }
  no.addEventListener('change', atualizar);
  atualizar();
  return { no: no, valores: valores, atualizar: atualizar };
}

/** Caixa de seleção múltipla de serviços, agrupada por especialidade. */
function seletorServicos(servicos, especialidades, marcados, somenteLeitura) {
  var no = el('div', { class: 'seletor' });
  var nomesEsp = {};
  especialidades.forEach(function (e) { nomesEsp[e.id] = e.nome; });
  servicos.forEach(function (s) {
    no.appendChild(el('label', { class: 'opcao-check' }, [
      el('input', { type: 'checkbox', value: s.id, checked: marcados.indexOf(s.id) >= 0, disabled: somenteLeitura }),
      el('span', { class: 'cor', style: 'background:' + corValida(s.cor, '#ccc') }), ' ', s.nome,
      el('small', { class: 'info' }, ' · ' + (nomesEsp[s.especialidade_id] || ''))
    ]));
  });
  return { no: no, valores: function () {
    return Array.prototype.filter.call(no.querySelectorAll('input'), function (i) { return i.checked; }).map(function (i) { return i.value; });
  } };
}

function corValida(c, padrao) { return /^#[0-9a-f]{6}$/i.test(c || '') ? c : padrao; }

function formatarMoeda(v) {
  return v === '' || v === null || v === undefined ? '' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Minutos -> "50 min", "1 h", "1 h 30 min" (igual a duracaoTexto_ do servidor). */
function duracaoTexto(min) {
  var m = Math.round(Number(min) || 0), h = Math.floor(m / 60), r = m % 60;
  return h ? h + ' h' + (r ? ' ' + r + ' min' : '') : r + ' min';
}

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

function abrirModal(conteudo) {
  var m = $('modal');
  limpar(m).appendChild(el('div', { class: 'janela', role: 'dialog', 'aria-modal': 'true' }, conteudo));
  m.hidden = false;
  document.body.classList.add('com-modal');
  var primeiro = m.querySelector('input, select, textarea, button');
  if (primeiro && !telaEstreita()) primeiro.focus();
}

function fecharModal() {
  var m = $('modal');
  m.hidden = true;
  limpar(m);
  document.body.classList.remove('com-modal');
  if (TELA.redesenhoPendente) agendarRedesenho();
}

document.addEventListener('keydown', function (ev) {
  if (ev.key !== 'Escape') return;
  if (!$('modal').hidden) fecharModal();
  else if (!$('gaveta').hidden) fecharGaveta();
});

// ---------------------------------------------------------------------------
// Formulário genérico a partir do schema
// ---------------------------------------------------------------------------

/**
 * Monta o formulário de uma entidade.
 * esquema: resultado de apiEsquema; registro: valores atuais (ou {});
 * refs: { NomeEntidade: [{id, nome}] } para campos do tipo ref.
 */
function montarFormulario(esquema, registro, refs, aoSalvar) {
  var form = el('form', { class: 'form', novalidate: true });
  var caixaErros = el('div', { class: 'erros', hidden: true });
  form.appendChild(caixaErros);

  var campos = esquema.campos.filter(function (c) { return !c.sistema; });
  var grupos = {};
  var ordem = [];
  campos.forEach(function (c) {
    var g = c.grupo || '';
    if (!grupos[g]) { grupos[g] = []; ordem.push(g); }
    grupos[g].push(c);
  });

  var wrappers = {};
  ordem.forEach(function (g) {
    var fs = el('fieldset', {}, g ? el('legend', {}, g) : null);
    grupos[g].forEach(function (c) {
      var w = campoDeFormulario(c, registro[c.chave], refs);
      wrappers[c.chave] = { campo: c, no: w };
      fs.appendChild(w);
    });
    form.appendChild(fs);
  });

  function valoresAtuais() {
    var v = {};
    campos.forEach(function (c) {
      var inp = form.elements[c.chave];
      if (!inp) return;
      v[c.chave] = c.tipo === 'bool' ? inp.checked : inp.value;
    });
    return v;
  }

  function atualizarVisibilidade() {
    var v = Object.assign({}, registro, valoresAtuais());
    Object.keys(wrappers).forEach(function (k) {
      var c = wrappers[k].campo;
      if (!c.visivelSe) return;
      var visivel = Object.keys(c.visivelSe).every(function (dep) { return c.visivelSe[dep].indexOf(String(v[dep] || '')) >= 0; });
      wrappers[k].no.hidden = !visivel;
    });
  }
  form.addEventListener('change', atualizarVisibilidade);
  atualizarVisibilidade();

  var salvar = el('button', { class: 'btn primario', type: 'submit' }, 'Salvar');
  form.appendChild(el('div', { class: 'rodape-form' }, [
    el('button', { class: 'btn', type: 'button', onclick: fecharModal }, 'Cancelar'), salvar
  ]));

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    salvar.disabled = true;
    caixaErros.hidden = true;
    var dados = valoresAtuais();
    if (registro.id) dados.id = registro.id;
    aoSalvar(dados).catch(function (e) {
      caixaErros.textContent = e.message;
      caixaErros.hidden = false;
      caixaErros.scrollIntoView({ block: 'nearest' });
    }).then(function () { salvar.disabled = false; });
  });
  return form;
}

function campoDeFormulario(c, valor, refs) {
  var id = 'f_' + c.chave;
  var v = valor === undefined || valor === null ? (c.padrao !== undefined ? c.padrao : '') : valor;
  var rotulo = [c.rotulo, c.obrigatorio ? el('span', { class: 'obrig' }, ' *') : null];

  if (c.tipo === 'bool') {
    return el('div', { class: 'campo check' }, el('label', {}, [
      el('input', { type: 'checkbox', name: c.chave, id: id, checked: v === true || v === 'TRUE' }), c.rotulo
    ]));
  }

  var entrada;
  if (c.unidadeTempo) {
    // Duração: o admin digita em minutos ou horas; o campo enviado (oculto) vai sempre em minutos.
    var oculto = el('input', { type: 'hidden', name: c.chave, value: v });
    var emHoras = v !== '' && Number(v) >= 60 && Number(v) % 30 === 0;
    var numero = el('input', { type: 'number', id: id, min: '0', step: 'any', style: 'flex:1',
      value: v === '' ? '' : (emHoras ? Number(v) / 60 : v) });
    var unidade = el('select', { style: 'width:auto' }, [
      el('option', { value: '1', selected: !emHoras }, 'minutos'),
      el('option', { value: '60', selected: emHoras }, 'horas')
    ]);
    var sincronizar = function () {
      var n = Number(String(numero.value).replace(',', '.'));
      oculto.value = numero.value === '' || !isFinite(n) ? numero.value : String(Math.round(n * Number(unidade.value)));
    };
    numero.addEventListener('input', sincronizar);
    unidade.addEventListener('change', sincronizar);
    entrada = el('div', { style: 'display:flex;gap:8px' }, [numero, unidade, oculto]);
  } else if (c.tipo === 'opcao' || c.tipo === 'ref') {
    var opcoes = c.tipo === 'opcao'
      ? c.opcoes
      : (refs[c.ref] || []).map(function (r) { return { valor: r.id, rotulo: r.nome || r.id }; });
    entrada = el('select', { name: c.chave, id: id },
      [el('option', { value: '' }, '— selecione —')].concat(opcoes.map(function (o) {
        return el('option', { value: o.valor, selected: String(o.valor) === String(v) }, o.rotulo);
      })));
  } else if (c.tipo === 'texto_longo') {
    entrada = el('textarea', { name: c.chave, id: id, value: v });
  } else {
    var tipos = { numero: 'number', moeda: 'number', data: 'date', hora: 'time', datahora: 'datetime-local', mes: 'month', email: 'email', telefone: 'tel', cor: 'color' };
    entrada = el('input', {
      type: tipos[c.tipo] || 'text', name: c.chave, id: id, value: c.tipo === 'datahora' ? String(v).slice(0, 16) : v,
      step: c.tipo === 'moeda' ? '0.01' : (c.inteiro ? '1' : undefined), min: c.min, max: c.max,
      placeholder: c.tipo === 'cpf' ? '000.000.000-00' : '',
      inputmode: c.tipo === 'cpf' ? 'numeric' : undefined
    });
  }
  return el('div', { class: 'campo' }, [el('label', { for: id }, rotulo), entrada]);
}

// ---------------------------------------------------------------------------
// Tela genérica de cadastro (lista + formulário)
// ---------------------------------------------------------------------------

/** colunas: chaves a mostrar na tabela (padrão: os 4 primeiros campos não-sistema). */
function telaCadastro(container, entidade, colunas) {
  limpar(container).appendChild(el('div', { class: 'carregando' }, 'Carregando…'));
  var estado = { inativos: false };

  api('apiEsquema', entidade).then(function (esquema) {
    var refsNecessarias = esquema.campos.filter(function (c) { return c.tipo === 'ref'; })
      .map(function (c) { return c.ref; })
      .filter(function (r, i, a) { return a.indexOf(r) === i; });
    return Promise.all(refsNecessarias.map(function (r) {
      return api('apiListar', r, { incluirInativos: true }).catch(function () { return []; });
    })).then(function (listas) {
      var refs = {};
      refsNecessarias.forEach(function (r, i) { refs[r] = listas[i]; });
      montar(esquema, refs);
    });
  }).catch(function (e) { erroNaTela(container, e); });

  function montar(esquema, refs) {
    var cols = (colunas || esquema.campos.filter(function (c) { return !c.sistema; }).slice(0, 4).map(function (c) { return c.chave; }))
      .map(function (k) { return esquema.campos.filter(function (c) { return c.chave === k; })[0]; })
      .filter(Boolean);
    var corpo = el('div');
    var barra = el('div', { class: 'barra' }, [
      el('label', {}, [el('input', { type: 'checkbox', onchange: function (ev) { estado.inativos = ev.target.checked; carregar(); } }), ' Mostrar inativos']),
      el('span', { class: 'espaco' }),
      esquema.podeEscrever ? el('button', { class: 'btn primario', onclick: function () { editar({}); } }, '+ Novo') : el('span', { class: 'info' }, 'Somente leitura')
    ]);
    limpar(container).appendChild(barra);
    container.appendChild(corpo);

    function texto(c, r) {
      var v = r[c.chave];
      if (c.tipo === 'ref') {
        var achado = (refs[c.ref] || []).filter(function (x) { return x.id === v; })[0];
        return achado ? achado.nome : '';
      }
      if (c.tipo === 'opcao') {
        var o = (c.opcoes || []).filter(function (x) { return String(x.valor) === String(v); })[0];
        return o ? o.rotulo : v;
      }
      if (c.tipo === 'bool') return v ? 'Sim' : 'Não';
      if (c.tipo === 'moeda') return formatarMoeda(v);
      if (c.unidadeTempo) return v === '' || v === undefined ? '' : duracaoTexto(v);
      if (c.tipo === 'data' || c.tipo === 'datahora') return formatarDataHora(v);
      if (c.tipo === 'cor') return v ? el('span', { class: 'cor', style: 'background:' + corValida(v, '#fff') }) : '';
      return v;
    }

    function carregar() {
      limpar(corpo).appendChild(el('div', { class: 'carregando' }, 'Carregando…'));
      api('apiListar', entidade, { incluirInativos: estado.inativos }).then(function (lista) {
        limpar(corpo);
        if (!lista.length) { corpo.appendChild(el('div', { class: 'vazio' }, 'Nenhum registro.')); return; }
        lista.sort(function (a, b) { return String(a[cols[0].chave]).localeCompare(String(b[cols[0].chave]), 'pt-BR'); });
        var tabela = el('table', { class: 'tabela cartoes' }, [
          el('thead', {}, el('tr', {}, cols.map(function (c) { return el('th', {}, c.rotulo); }).concat(esquema.podeEscrever ? [el('th', {}, '')] : []))),
          el('tbody', {}, lista.map(function (r) {
            return el('tr', { class: r.ativo === false ? 'inativo' : '' }, cols.map(function (c) { return el('td', { 'data-rotulo': c.rotulo }, texto(c, r)); })
              .concat(esquema.podeEscrever ? [el('td', { class: 'acoes' }, [
                el('button', { class: 'btn', onclick: function () { editar(r); } }, 'Editar'), ' ',
                el('button', { class: 'btn' + (r.ativo === false ? '' : ' perigo'), onclick: function () { alternarAtivo(r); } }, r.ativo === false ? 'Reativar' : 'Inativar')
              ])] : []));
          }))
        ]);
        corpo.appendChild(tabela);
      }).catch(function (e) { erroNaTela(corpo, e); });
    }

    function editar(r) {
      abrirModal([
        el('h2', {}, (r.id ? 'Editar – ' : 'Novo – ') + esquema.rotulo),
        montarFormulario(esquema, r, refs, function (dados) {
          return api('apiSalvar', entidade, dados).then(function () {
            fecharModal();
            avisar('Salvo.');
            carregar();
          });
        })
      ]);
    }

    function alternarAtivo(r) {
      var reativar = r.ativo === false;
      if (!reativar && !confirm('Inativar este registro? Ele continua no histórico e pode ser reativado.')) return;
      api('apiDefinirAtivo', entidade, r.id, reativar).then(function () {
        avisar(reativar ? 'Reativado.' : 'Inativado.');
        carregar();
      }).catch(function (e) { avisar(e.message, true); });
    }

    carregar();
  }
}

// ---------------------------------------------------------------------------
// Telas gerais
// ---------------------------------------------------------------------------

var abaCadastros = 'Especialidades';

var TELAS = {
  inicio: function (c) {
    var primeiro = String(SESSAO.usuario.nome || '').split(' ')[0];
    limpar(c).appendChild(el('h1', {}, saudacao() + ', ' + primeiro));
    c.appendChild(painelProximosDias());
  },

  cadastros: function (c) {
    limpar(c).appendChild(el('h1', {}, 'Cadastros-base'));
    var abas = [
      { id: 'Especialidades', rotulo: 'Especialidades', cols: ['nome', 'descricao'] },
      { id: 'Servicos', rotulo: 'Serviços', cols: ['nome', 'especialidade_id', 'duracao_min', 'valor_padrao', 'cobranca', 'cor'] },
      { id: 'Espacos', rotulo: 'Espaços', cols: ['nome', 'capacidade', 'descricao'] }
    ];
    var barra = el('div', { class: 'abas', role: 'tablist' });
    var area = el('div');
    c.appendChild(barra);
    c.appendChild(area);
    function abrir(a) {
      abaCadastros = a.id;
      Array.prototype.forEach.call(barra.children, function (b) { b.classList.toggle('ativo', b.dataset.id === a.id); });
      telaCadastro(area, a.id, a.cols);
    }
    abas.forEach(function (a) {
      var b = el('button', { role: 'tab', type: 'button', onclick: function () { abrir(a); } }, a.rotulo);
      b.dataset.id = a.id;
      barra.appendChild(b);
    });
    abrir(abas.filter(function (a) { return a.id === abaCadastros; })[0] || abas[0]);
  },

  usuarios: function (c) {
    limpar(c).appendChild(el('h1', {}, 'Usuários do sistema'));
    c.appendChild(el('p', { class: 'info' }, 'Ao salvar, o sistema compartilha automaticamente a pasta, a planilha e a agenda conforme o perfil. A pessoa precisa ter conta Google.'));
    var barra = el('div', { class: 'barra' }, [el('span', { class: 'espaco' }), el('button', { class: 'btn primario', onclick: function () { editar({ ativo: true, perfil: 'SECRETARIA' }); } }, '+ Novo usuário')]);
    var corpo = el('div', { class: 'carregando' }, 'Carregando…');
    c.appendChild(barra);
    c.appendChild(corpo);

    function carregar() {
      api('apiUsuariosListar').then(function (lista) {
        limpar(corpo).className = '';
        corpo.appendChild(el('table', { class: 'tabela cartoes' }, [
          el('thead', {}, el('tr', {}, ['Nome', 'E-mail', 'Perfil', 'Situação', ''].map(function (h) { return el('th', {}, h); }))),
          el('tbody', {}, lista.map(function (u) {
            return el('tr', { class: u.ativo ? '' : 'inativo' }, [
              el('td', { 'data-rotulo': 'Nome' }, [u.nome, u.dono ? el('span', { class: 'etiqueta', style: 'margin-left:6px' }, 'conta da clínica') : null]),
              el('td', { 'data-rotulo': 'E-mail' }, u.email),
              el('td', { 'data-rotulo': 'Perfil' }, rotuloPerfil(u.perfil)),
              el('td', { 'data-rotulo': 'Situação' }, u.ativo ? 'Ativo' : 'Inativo'),
              el('td', { class: 'acoes' }, u.dono ? '' : el('button', { class: 'btn', onclick: function () { editar(u); } }, 'Editar'))
            ]);
          }))
        ]));
      }).catch(function (e) { erroNaTela(corpo, e); });
    }

    function editar(u) {
      var esquema = {
        campos: [
          { chave: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true },
          { chave: 'email', rotulo: 'E-mail Google', tipo: 'email', obrigatorio: true },
          { chave: 'perfil', rotulo: 'Perfil', tipo: 'opcao', obrigatorio: true, opcoes: ['SECRETARIA', 'ADMIN'].map(function (p) { return { valor: p, rotulo: rotuloPerfil(p) }; }) },
          { chave: 'ativo', rotulo: 'Ativo', tipo: 'bool' }
        ]
      };
      var form = montarFormulario(esquema, u, {}, function (dados) {
        return api('apiUsuarioSalvar', dados).then(function () {
          fecharModal();
          avisar('Usuário salvo e acessos atualizados.');
          carregar();
        });
      });
      if (u.email) form.elements.email.readOnly = true;
      abrirModal([el('h2', {}, u.email ? 'Editar usuário' : 'Novo usuário'), form]);
    }

    carregar();
  },

  config: function (c) {
    limpar(c).appendChild(el('h1', {}, 'Configurações'));
    var corpo = el('div', { class: 'carregando' }, 'Carregando…');
    c.appendChild(painelLembretes());
    c.appendChild(corpo);
    api('apiListar', 'Config').then(function (lista) {
      limpar(corpo).className = '';
      lista.sort(function (a, b) { return a.chave.localeCompare(b.chave); });
      corpo.appendChild(el('table', { class: 'tabela cartoes' }, [
        el('thead', {}, el('tr', {}, ['Configuração', 'Valor', ''].map(function (h) { return el('th', {}, h); }))),
        el('tbody', {}, lista.map(function (cfg) {
          return el('tr', {}, [
            el('td', {}, [el('div', {}, cfg.descricao || cfg.chave), el('small', { class: 'info' }, cfg.chave)]),
            el('td', { style: 'white-space:pre-wrap', 'data-rotulo': 'Valor' }, cfg.valor),
            el('td', { class: 'acoes' }, el('button', { class: 'btn', onclick: function () { editar(cfg); } }, 'Editar'))
          ]);
        }))
      ]));
    }).catch(function (e) { erroNaTela(corpo, e); });

    function editar(cfg) {
      var esquema = { campos: [{ chave: 'valor', rotulo: cfg.descricao || cfg.chave, tipo: 'texto_longo' }] };
      abrirModal([el('h2', {}, 'Editar configuração'), montarFormulario(esquema, cfg, {}, function (dados) {
        return api('apiSalvar', 'Config', { id: cfg.id, chave: cfg.chave, descricao: cfg.descricao, valor: dados.valor }).then(function () {
          fecharModal();
          avisar('Configuração salva.');
          navegar();
        });
      })]);
    }
  },

  auditoria: function (c) {
    limpar(c).appendChild(el('h1', {}, 'Auditoria'));
    c.appendChild(el('p', { class: 'info' }, 'Últimos 500 registros, do mais recente para o mais antigo.'));
    var corpo = el('div', { class: 'carregando' }, 'Carregando…');
    c.appendChild(corpo);
    api('apiListar', 'Auditoria').then(function (lista) {
      limpar(corpo).className = '';
      if (!lista.length) { corpo.appendChild(el('div', { class: 'vazio' }, 'Nenhum registro.')); return; }
      corpo.appendChild(el('table', { class: 'tabela cartoes' }, [
        el('thead', {}, el('tr', {}, ['Data/hora', 'Usuário', 'Ação', 'Cadastro', 'Detalhe'].map(function (h) { return el('th', {}, h); }))),
        el('tbody', {}, lista.map(function (a) {
          return el('tr', {}, [
            el('td', { style: 'white-space:nowrap', 'data-rotulo': 'Data/hora' }, formatarDataHora(a.ts)), el('td', { 'data-rotulo': 'Usuário' }, a.usuario),
            el('td', { 'data-rotulo': 'Ação' }, a.acao), el('td', { 'data-rotulo': 'Cadastro' }, a.entidade),
            el('td', { class: 'detalhe-aud', 'data-rotulo': 'Detalhe' }, a.detalhe)
          ]);
        }))
      ]));
    }).catch(function (e) { erroNaTela(corpo, e); });
  },

  arquivos: function (c) {
    limpar(c).appendChild(el('h1', {}, 'Arquivos'));
    c.appendChild(el('div', { class: 'vazio' }, [
      el('p', { style: 'margin-top:0' }, '🗂 As pastas do Drive dentro do app chegam na próxima etapa (fase H4).'),
      el('p', { class: 'info', style: 'margin-bottom:0' }, 'Por enquanto, os documentos de cada paciente ficam na ficha dele (menu Pacientes) e os dos funcionários, na ficha do funcionário.')
    ]));
  }
};

function saudacao() {
  var h = Number(new Date(Date.now() - 4 * 3600000).toISOString().slice(11, 13));
  return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
}

/** Primeiro nome + inicial do sobrenome ("Helena S."), para listas curtas no celular. */
function nomeCurto(nome) {
  var p = String(nome || '').trim().split(/\s+/);
  return p.length > 1 ? p[0] + ' ' + p[p.length - 1].charAt(0) + '.' : p[0] || '';
}

/**
 * Quadro da tela Início: resumo de hoje, aniversários, hoje (em destaque) e os
 * próximos 2 dias, com o lembrete de ligar para a família e "Marcar como confirmado".
 */
function painelProximosDias() {
  var NOMES_DIA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  var corpo = el('div', { class: 'carregando' }, 'Carregando atendimentos…');
  var resumo = el('div', { class: 'resumo-hoje', hidden: true });
  var aniv = el('div', { class: 'aniversarios', hidden: true });
  var caixa = el('div', {}, [
    aniv,
    resumo,
    el('div', { class: 'cartao' }, [
      el('div', { class: 'barra' }, [
        el('h2', { style: 'margin:0' }, 'Atendimentos de hoje e dos próximos dias'),
        el('span', { class: 'espaco' }),
        el('button', { class: 'btn', onclick: function () { carregar(true); } }, '↻ Atualizar')
      ]),
      corpo
    ])
  ]);

  /** forcar: botão Atualizar – busca no servidor agora. */
  function carregar(forcar) {
    (forcar === true ? apiServidor : api)('apiPainelInicio').then(function (r) {
      montarAniversarios(r.aniversarios || []);
      montar(r.dias);
    }).catch(function (e) { erroNaTela(corpo, e); });
  }

  /** Aviso à equipe: aniversários de hoje (destaque) e de amanhã. Sem aniversários, some. */
  function montarAniversarios(lista) {
    limpar(aniv);
    aniv.hidden = !lista.length;
    lista.forEach(function (x) {
      var hojeSim = x.quando === 'HOJE';
      var partes = [el('span', { class: 'quando' }, hojeSim ? '🎂 Hoje: aniversário de ' : '🎈 Amanhã: aniversário de ')];
      if (x.tipo === 'PACIENTE') {
        partes.push(el('button', { class: 'btn btn-link nome-aniv', type: 'button', title: 'Abrir a ficha do paciente',
          onclick: function () { abrirFichaPaciente(x.paciente_id); } }, x.nome));
        partes.push(' (paciente' + (x.idade ? ', ' + (hojeSim ? 'completa ' : 'completa amanhã ') + x.idade + (x.idade === 1 ? ' ano' : ' anos') : '') + ')');
        partes.push(el('span', { class: 'info' }, [' · ☎ ', x.responsavel
          ? [x.responsavel.nome + ' – ', telefoneLink(x.responsavel.telefone)]
          : 'sem responsável cadastrado']));
      } else if (x.tipo === 'FUNCIONARIO') {
        partes.push(el('strong', {}, x.nome));
        partes.push(' (' + (x.vinculo_rotulo || 'equipe').toLowerCase() + ' da equipe)');
        if (x.telefone) partes.push(el('span', { class: 'info' }, [' · ☎ ', telefoneLink(x.telefone)]));
      } else {
        partes.push(el('strong', {}, x.nome));
        partes.push(' (' + (x.parentesco ? x.parentesco.toLowerCase() + ', ' : '') + 'responsável de ');
        x.pacientes.forEach(function (p, i) {
          if (i) partes.push(i === x.pacientes.length - 1 ? ' e ' : ', ');
          partes.push(el('button', { class: 'btn btn-link nome-aniv', type: 'button', title: 'Abrir a ficha do paciente',
            onclick: function () { abrirFichaPaciente(p.id); } }, p.nome));
        });
        partes.push(')');
        partes.push(el('span', { class: 'info' }, [' · ☎ ', telefoneLink(x.telefone)]));
      }
      aniv.appendChild(el('div', { class: 'aniv-item' + (hojeSim ? ' hoje' : '') }, partes));
    });
  }

  function montarResumo(d) {
    var ativos = d.itens.filter(function (a) { return a.status !== 'CANCELADO' && a.status !== 'REMARCADO'; });
    var aConfirmar = d.itens.filter(function (a) { return a.status === 'AGENDADO' && !a.confirmado; }).length;
    var faltas = d.itens.filter(function (a) { return a.status === 'FALTA' || a.status === 'FALTA_JUSTIFICADA'; }).length;
    limpar(resumo).hidden = false;
    [[ativos.length, 'hoje'], [aConfirmar, 'a confirmar'], [faltas, faltas === 1 ? 'falta' : 'faltas']].forEach(function (x) {
      resumo.appendChild(el('div', { class: 'cartao' }, [el('b', {}, String(x[0])), el('span', {}, x[1])]));
    });
  }

  function montar(dias) {
    limpar(corpo).className = 'painel-dias';
    if (dias[0]) montarResumo(dias[0]);
    dias.forEach(function (d, i) {
      var titulo = (i === 0 ? 'Hoje' : i === 1 ? 'Amanhã' : 'Depois de amanhã') + ' · ' + NOMES_DIA[diaSemanaIso(d.data)] + ' ' + dataBr(d.data);
      var contagem = el('div', { class: 'info', style: 'font-weight:normal' });
      // Recalculado também ao confirmar/desfazer, sem recarregar o quadro.
      function contar() {
        var aConfirmar = d.itens.filter(function (a) { return a.status === 'AGENDADO' && !a.confirmado; }).length;
        contagem.textContent = d.itens.length + ' atendimento(s)' + (aConfirmar ? ' · ' + aConfirmar + ' a confirmar' : '');
        if (i === 0) montarResumo(d);
      }
      contar();
      var col = el('div', { class: 'painel-dia' + (d.hoje ? ' hoje' : '') }, [
        el('div', { class: 'cab-coluna' }, [titulo, contagem])
      ]);
      if (!d.itens.length) col.appendChild(el('div', { class: 'info vazio-col' }, 'Nenhum atendimento.'));
      d.itens.forEach(function (a) { col.appendChild(cartaoPainel(a, contar)); });
      corpo.appendChild(col);
    });
  }

  function cartaoPainel(a, aoMudar) {
    var cor = corValida(a.cor, '#78909c');
    var agendado = a.status === 'AGENDADO';
    var area = el('div', { class: 'confirmacao' });
    function desenharConfirmacao() {
      limpar(area);
      if (!agendado) return;
      if (a.confirmado) {
        area.appendChild(el('div', { class: 'ok-txt' }, '✅ Confirmado por ' + (a.confirmado_por_nome || a.confirmado_por) + ' às ' + hora(a.confirmado_em) +
          (a.confirmado_em.slice(0, 10) !== hojeIso() ? ' de ' + dataBr(a.confirmado_em) : '')));
        area.appendChild(el('button', { class: 'btn btn-link', onclick: function () { confirmar(false); } }, 'desfazer'));
      } else {
        area.appendChild(el('div', { class: 'alerta-txt' }, '📞 Entrar em contato com a família'));
        var tel = a.responsavel && soDigitos(a.responsavel.telefone);
        area.appendChild(el('div', { class: 'acoes-linha' }, [
          tel ? el('a', { class: 'btn mini', href: 'tel:' + tel }, '☎ Ligar') : null,
          el('button', { class: 'btn primario mini', onclick: function () { confirmar(true); } }, 'Marcar como confirmado')
        ]));
      }
    }
    function confirmar(sim) {
      Array.prototype.forEach.call(area.querySelectorAll('button'), function (b) { b.disabled = true; });
      api('apiAtendimentoConfirmar', a.id, sim).then(function (r) {
        a.confirmado = r.confirmado; a.confirmado_por = r.confirmado_por; a.confirmado_por_nome = r.confirmado_por_nome; a.confirmado_em = r.confirmado_em;
        desenharConfirmacao();
        aoMudar();
        avisar(sim ? 'Atendimento confirmado.' : 'Confirmação desfeita.');
      }).catch(function (e) { desenharConfirmacao(); avisar(e.message, true); });
    }
    desenharConfirmacao();
    var faltou = a.status === 'FALTA' || a.status === 'FALTA_JUSTIFICADA';
    var riscado = a.status === 'CANCELADO' || a.status === 'REMARCADO';
    return el('div', { class: 'cartao-painel' + (faltou || riscado ? ' inativo' : '') + (riscado ? ' riscado' : ''), style: 'border-left-color:' + cor }, [
      el('button', { class: 'cab-painel', type: 'button', title: 'Abrir ações do atendimento',
        onclick: function () { abrirAcoesAtendimento(a, carregar); } }, [
        el('b', {}, hora(a.inicio) + '–' + hora(a.fim)), ' ', (typeof ICONE_STATUS !== 'undefined' && ICONE_STATUS[a.status]) || '', ' ', a.servico
      ]),
      el('div', {}, ['Paciente: ', el('strong', {}, a.paciente)]),
      el('div', { class: 'info' }, 'Terapeuta: ' + a.terapeuta),
      el('div', { class: 'info' }, 'Espaço: ' + a.espaco),
      a.responsavel ? el('div', { class: 'info' }, ['☎ ' + a.responsavel.nome + ' – ', telefoneLink(a.responsavel.telefone)])
        : el('div', { class: 'info' }, '☎ sem responsável cadastrado'),
      area
    ]);
  }

  carregar();
  return caixa;
}

/** Telefone clicável (abre o discador no celular). */
function telefoneLink(t) {
  var d = soDigitos(t);
  return d ? el('a', { href: 'tel:' + d, class: 'tel' }, t) : '(sem telefone)';
}

/** Cartão de lembretes em Configurações: prévia e envio manual (mesma lógica do gatilho diário). */
function painelLembretes() {
  var saida = el('div');
  var enviar = el('button', { class: 'btn primario', onclick: function () {
    if (!confirm('Enviar agora os lembretes de amanhã? Quem já recebeu não recebe de novo.')) return;
    enviar.disabled = true;
    api('apiLembretesEnviarAgora').then(function (r) {
      enviar.disabled = false;
      avisar('Lembretes: ' + r.enviados + ' enviado(s)' + (r.erros ? ', ' + r.erros + ' com erro' : '') + (r.pendentes ? ', ' + r.pendentes + ' sem cota' : '') + '.');
      previa();
    }).catch(function (e) { enviar.disabled = false; avisar(e.message, true); });
  } }, 'Enviar lembretes de amanhã agora');

  function previa() {
    limpar(saida).appendChild(el('div', { class: 'carregando' }, 'Verificando…'));
    api('apiLembretesPrevia').then(function (p) {
      limpar(saida);
      saida.appendChild(el('p', {}, 'Atendimentos agendados para ' + formatarDataHora(p.dataAlvo) + ': ' + p.atendimentos +
        ' · e-mails a enviar: ' + p.emails.length + ' · cota de e-mail restante hoje: ' + p.cotaRestante));
      if (!p.podeEnviarPorAqui) saida.appendChild(el('p', { class: 'alerta-txt' }, 'O envio manual só funciona com a conta da clínica (os e-mails saem do Gmail dela).'));
      if (!p.emails.length) saida.appendChild(el('p', { class: 'info' }, 'Nada a enviar: ou não há responsáveis com "recebe lembretes" e e-mail, ou todos já receberam.'));
      p.emails.forEach(function (m) {
        saida.appendChild(el('div', {}, [el('strong', {}, m.para), ' – ', m.assunto]));
        saida.appendChild(el('div', { class: 'lembrete-previa' }, m.corpo));
      });
    }).catch(function (e) { erroNaTela(saida, e); });
  }

  return el('div', { class: 'cartao' }, [
    el('h2', { style: 'margin-top:0' }, 'Lembretes por e-mail'),
    el('p', { class: 'info' }, 'O envio automático roda todo dia no horário de "lembrete_hora". Cada responsável recebe um único e-mail por atendimento, mesmo que o envio rode de novo.'),
    el('div', { class: 'barra' }, [el('button', { class: 'btn', onclick: previa }, 'Ver prévia de amanhã'), enviar]),
    saida
  ]);
}

function telaEmBreve(c, menu) {
  limpar(c).appendChild(el('h1', {}, menu.rotulo));
  c.appendChild(el('div', { class: 'vazio' }, 'Esta tela será construída na Fase ' + menu.fase + '.'));
}

// ---------------------------------------------------------------------------
// Menus: barra lateral (computador), barra inferior e gaveta "Mais" (celular)
// ---------------------------------------------------------------------------

var ICONES_MENU = {
  inicio: '⌂', agenda: '🗓', pacientes: '👧', funcionarios: '🧑‍⚕️', frequencia: '📋', arquivos: '🗂',
  cadastros: '⚙', orcamentos: '💲', custohora: '⏱', usuarios: '👥', config: '🔧', auditoria: '🔎'
};
var MENUS_ADMINISTRACAO = { cadastros: 1, orcamentos: 1, custohora: 1, usuarios: 1, config: 1, auditoria: 1 };
var MELHOR_NO_PC = { orcamentos: 1, custohora: 1 };
var BARRA_INFERIOR = ['inicio', 'agenda', 'pacientes', 'arquivos'];

/** Menus do servidor (já filtrados pelo perfil) + "Arquivos" (tela da H4, aqui só o aviso). */
function menusDoApp() {
  var lista = SESSAO.menus.slice();
  if (!lista.some(function (m) { return m.id === 'arquivos'; })) {
    var pos = lista.map(function (m) { return m.id; }).indexOf('frequencia');
    lista.splice(pos >= 0 ? pos + 1 : lista.length, 0, { id: 'arquivos', rotulo: 'Arquivos', fase: 0 });
  }
  return lista;
}

function linkMenu(m, classe) {
  var a = el('a', { href: '#' + m.id, class: classe || '' }, [
    el('span', { class: 'i', 'aria-hidden': 'true' }, ICONES_MENU[m.id] || '•'),
    el('span', { class: 'rot' }, m.rotulo),
    MELHOR_NO_PC[m.id] ? el('span', { class: 'pc' }, 'melhor no PC') : null,
    m.fase ? el('span', { class: 'breve' }, 'em breve') : null
  ]);
  a.dataset.id = m.id;
  return a;
}

function montarMenus() {
  var menus = menusDoApp();
  var lateral = limpar($('menu'));
  var gav = limpar($('gavetaMenus'));
  var secAdmin = false;
  menus.forEach(function (m) {
    if (MENUS_ADMINISTRACAO[m.id] && !secAdmin) {
      secAdmin = true;
      lateral.appendChild(el('div', { class: 'sec' }, 'Administração'));
      gav.appendChild(el('div', { class: 'sec' }, 'Administração'));
    }
    lateral.appendChild(linkMenu(m));
    gav.appendChild(linkMenu(m));
  });
  var inf = limpar($('navInferior'));
  BARRA_INFERIOR.forEach(function (id) {
    var m = menus.filter(function (x) { return x.id === id; })[0];
    if (m) inf.appendChild(linkMenu(m));
  });
  inf.appendChild(el('button', { type: 'button', class: 'mais', onclick: abrirGaveta, 'aria-haspopup': 'dialog' }, [
    el('span', { class: 'i', 'aria-hidden': 'true' }, '☰'), el('span', { class: 'rot' }, 'Mais')
  ]));
}

function abrirGaveta() {
  $('gaveta').hidden = false;
  document.body.classList.add('com-modal');
  var primeiro = $('gaveta').querySelector('a');
  if (primeiro) primeiro.focus();
}
function fecharGaveta() {
  $('gaveta').hidden = true;
  document.body.classList.remove('com-modal');
}

// ---------------------------------------------------------------------------
// Navegação (#tela ou #tela/parametro, ex.: #pacientes/ID)
// ---------------------------------------------------------------------------

/** Estado da tela aberta: chaves lidas (para redesenhar com dado novo) e se o usuário já mexeu. */
var TELA = { id: '', param: '', chaves: {}, suja: false, emVoo: 0, geracao: 0, redesenhoPendente: false };

/** Telas que são formulários grandes na própria página: nunca redesenhar sozinho. */
var TELAS_EDITAVEIS = { custohora: 1 };

function irPara(destino) {
  if (location.hash === '#' + destino) navegar(); else location.hash = destino;
}

/**
 * Abre a tela do #hash. silencioso: redesenho com dado novo (mantém a rolagem).
 */
function navegar(silencioso) {
  if (!SESSAO) return;
  var partes = (location.hash || '#inicio').slice(1).split('/');
  var menus = menusDoApp();
  var menu = menus.filter(function (m) { return m.id === partes[0]; })[0] || menus[0];
  var param = menu.id === partes[0] ? decodeURIComponent(partes.slice(1).join('/')) : '';
  if (!silencioso && !$('gaveta').hidden) fecharGaveta();
  Array.prototype.forEach.call(document.querySelectorAll('#menu a, #gavetaMenus a, #navInferior a'), function (a) {
    a.classList.toggle('ativo', a.dataset.id === menu.id);
    if (a.dataset.id === menu.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  });
  var mais = document.querySelector('#navInferior .mais');
  if (mais) mais.classList.toggle('ativo', BARRA_INFERIOR.indexOf(menu.id) < 0);
  $('tituloTela').textContent = menu.rotulo;
  document.title = menu.rotulo + ' · ' + (SESSAO.appNome || 'Jardim Terapêutico');

  var rolagem = window.scrollY;
  TELA.geracao++;
  TELA.id = menu.id; TELA.param = param; TELA.chaves = {}; TELA.suja = false; TELA.emVoo = 0; TELA.redesenhoPendente = false;
  mostrarEstadoDados();

  // Troca o contêiner por um novo a cada navegação: respostas que chegarem
  // depois (de uma tela que o usuário já deixou) desenham no nó antigo, fora
  // da página, em vez de sobrescrever a tela atual.
  var antigo = $('conteudo');
  var c = antigo.cloneNode(false);
  antigo.parentNode.replaceChild(c, antigo);
  var t0 = Date.now();
  if (menu.fase || !TELAS[menu.id]) telaEmBreve(c, menu);
  else {
    try {
      TELAS[menu.id](c, param);
    } catch (e) {
      console.error(e);
      erroNaTela(c, new Error('Não foi possível abrir esta tela. Recarregue a página; se repetir, avise o(a) administrador(a).'));
    }
  }
  if (silencioso) setTimeout(function () { window.scrollTo(0, rolagem); }, 0);
  else window.scrollTo(0, 0);
  medirTela(menu.id, t0, TELA.geracao);
}

/** Registra quanto a tela levou até não esperar mais nenhuma resposta do servidor. */
var aoTelaPronta = [];
function medirTela(id, t0, geracao) {
  function conferir() {
    if (geracao !== TELA.geracao) return;
    if (TELA.emVoo > 0 && Date.now() - t0 < 60000) { setTimeout(conferir, 30); return; }
    registrarTempo('tela ' + id + ': ' + (Date.now() - t0) + ' ms');
    aoTelaPronta.splice(0).forEach(function (fn) { fn(); });
  }
  setTimeout(conferir, 0);
}

/** O usuário mexeu em algum campo da tela: a partir daí, dado novo não redesenha sozinho. */
['input', 'change'].forEach(function (tipo) {
  document.addEventListener(tipo, function (ev) {
    if (ev.target && ev.target.closest && ev.target.closest('#conteudo')) TELA.suja = true;
  }, true);
});

var temporizadorRedesenho = null;
/** Chegou dado novo para algo que a tela mostra: redesenha (se der) ou oferece "ver dados novos". */
function agendarRedesenho() {
  clearTimeout(temporizadorRedesenho);
  temporizadorRedesenho = setTimeout(function () {
    var foco = document.activeElement;
    var digitando = foco && foco.closest && foco.closest('#conteudo') && /^(INPUT|SELECT|TEXTAREA)$/.test(foco.tagName);
    var livre = !TELA.param && !TELA.suja && !TELAS_EDITAVEIS[TELA.id] && $('modal').hidden && !digitando;
    if (livre) {
      TELA.redesenhoPendente = false;
      navegar(true);
      REDE.ultimaOk = Date.now();
    } else {
      TELA.redesenhoPendente = true;
    }
    mostrarEstadoDados();
  }, 80);
}

/** Indicador no topo: "Atualizando…", "Atualizado às HH:MM", "Dados novos – ver" ou "Sem conexão". */
function mostrarEstadoDados() {
  var b = $('estadoDados');
  if (!b) return;
  var rot = b.querySelector('.rot');
  b.className = 'estado-dados';
  if (!navigator.onLine || REDE.erro) { b.classList.add('off'); rot.textContent = 'Sem conexão'; b.title = 'Tentar de novo'; return; }
  if (REDE.emVoo > 0) { b.classList.add('girando'); rot.textContent = 'Atualizando…'; b.title = 'Buscando dados no servidor'; return; }
  if (TELA.redesenhoPendente) { b.classList.add('novo'); rot.textContent = 'Dados novos · ver'; b.title = 'Mostrar os dados novos'; return; }
  if (REDE.ultimaOk) {
    var min = Math.floor((Date.now() - REDE.ultimaOk) / 60000);
    rot.textContent = min < 1 ? 'Atualizado agora' : 'Atualizado há ' + min + ' min';
  } else rot.textContent = 'Atualizar';
  b.title = 'Buscar tudo de novo no servidor';
}
setInterval(mostrarEstadoDados, 30000);

/** Botão do indicador: com dados novos, mostra; senão, busca tudo de novo e redesenha a tela. */
function atualizarAgora() {
  if (TELA.redesenhoPendente && $('modal').hidden) { TELA.redesenhoPendente = false; navegar(true); return; }
  REDE.erro = false;
  CACHE.limpar();
  navegar(true);
  agendarPrecarga(300);
}

// ---------------------------------------------------------------------------
// Login com o Google (GIS) e modo simulado
// ---------------------------------------------------------------------------

var LOGIN = (function () {
  var pendenteRenovar = null;
  var nonce = '';
  var googlePronto = false;

  function novoNonce() {
    var a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }

  function perfilTeste() { return sessionStorage.getItem('jt_perfil_teste') || ''; }

  function mensagem(txt, erro) {
    var m = $('msgLogin');
    m.textContent = txt || '';
    m.className = 'msg-carga' + (erro ? ' erro-txt' : '');
  }

  /** Entra com o ID token (do Google ou, no simulado, do servidor local). */
  function entrar(credencial) {
    mensagem('Entrando…');
    $('areaBotoesLogin').classList.add('ocupado');
    var t0 = Date.now();
    return TRANSPORTE.login(credencial, { nonce: CONFIG.simulado ? '' : nonce, perfilTeste: perfilTeste() }).then(function (d) {
      registrarTempo('login: ' + (Date.now() - t0) + ' ms');
      var info = { usuario: d.usuario, menus: d.menus, ambiente: d.ambiente, appNome: d.appNome, perfilTeste: perfilTeste() };
      sessionStorage.setItem('jt_info', JSON.stringify(info));
      $('areaBotoesLogin').classList.remove('ocupado');
      mensagem('');
      entrarNoApp(info, true);
    }).catch(function (e) {
      $('areaBotoesLogin').classList.remove('ocupado');
      var txt = e.codigo === 'NAO_AUTORIZADO' ? 'Esta conta não tem acesso ao sistema. Peça ao(à) administrador(a) para cadastrá-la em Usuários.'
        : e.codigo === 'LOGIN_RECUSADO' ? 'O Google não confirmou o login. Tente de novo.'
          : e.message;
      mensagem(txt, true);
      nonce = novoNonce();
      if (googlePronto) iniciarGoogle(true);
    });
  }

  /** Recebe o token do botão do Google (ou do login silencioso). */
  function aoCredencial(resp) {
    if (pendenteRenovar) {
      var fim = pendenteRenovar;
      pendenteRenovar = null;
      TRANSPORTE.login(resp.credential, { nonce: nonce, perfilTeste: perfilTeste() })
        .then(function () { fim(true); }, function () { fim(false); });
      return;
    }
    entrar(resp.credential);
  }

  function iniciarGoogle(reiniciar, tentativas) {
    if (CONFIG.simulado) return;
    if (!window.google || !google.accounts || !google.accounts.id) {
      if ((tentativas || 0) > 50) { mensagem('Não foi possível carregar o login do Google. Verifique a internet e recarregue a página.', true); return; }
      setTimeout(function () { iniciarGoogle(reiniciar, (tentativas || 0) + 1); }, 200);
      return;
    }
    if (!nonce || reiniciar) nonce = novoNonce();
    google.accounts.id.initialize({
      client_id: CONFIG.clientId, nonce: nonce, callback: aoCredencial,
      auto_select: true, cancel_on_tap_outside: true, itp_support: true
    });
    googlePronto = true;
    var area = limpar($('botaoGoogle'));
    google.accounts.id.renderButton(area, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'pt-BR', width: 280 });
  }

  /** Login silencioso quando a sessão do servidor vence (o Google entrega um token novo sem clique). */
  function renovar() {
    if (CONFIG.simulado) {
      var email = sessionStorage.getItem('jt_simulado_email');
      if (!email) return Promise.resolve(false);
      return tokenSimulado(email).then(function (t) {
        return TRANSPORTE.login(t, { perfilTeste: perfilTeste() });
      }).then(function () { return true; }, function () { return false; });
    }
    if (!window.google || !google.accounts || !google.accounts.id) return Promise.resolve(false);
    return new Promise(function (ok) {
      if (!googlePronto) iniciarGoogle(true);
      pendenteRenovar = ok;
      var limite = setTimeout(function () { if (pendenteRenovar === ok) { pendenteRenovar = null; ok(false); } }, 20000);
      google.accounts.id.prompt(function (n) {
        if ((n.isNotDisplayed && n.isNotDisplayed()) || (n.isSkippedMoment && n.isSkippedMoment())) {
          clearTimeout(limite);
          if (pendenteRenovar === ok) { pendenteRenovar = null; ok(false); }
        }
      });
    });
  }

  function tokenSimulado(email) {
    return fetch(CONFIG.tokenUrl + '?email=' + encodeURIComponent(email), { cache: 'no-store' })
      .then(function (r) { return r.json(); }).then(function (j) { return j.credential; });
  }

  /** Botões do modo simulado: entra como uma das contas fictícias do servidor local. */
  function botoesSimulados() {
    var area = limpar($('botaoGoogle'));
    [['admin@teste.dev', 'Entrar como Administrador(a)'], ['secretaria@teste.dev', 'Entrar como Coordenador(a) Administrativo(a)']].forEach(function (x) {
      area.appendChild(el('button', { class: 'btn primario largo', type: 'button', onclick: function () {
        sessionStorage.setItem('jt_simulado_email', x[0]);
        tokenSimulado(x[0]).then(entrar).catch(function () { mensagem('O servidor local não respondeu. Rode "npm run pwa".', true); });
      } }, x[1]));
    });
  }

  function mostrar(msg) {
    $('telaCarga').hidden = true;
    $('app').hidden = true;
    $('telaLogin').hidden = false;
    var selo = $('seloLogin');
    selo.textContent = CONFIG.simulado ? 'MODO SIMULADO · dados fictícios' : CONFIG.ambiente === 'dev' ? 'AMBIENTE DE TESTE' : '';
    selo.hidden = !selo.textContent;
    // Perfil de teste "como Coordenador(a)": só no dev (o servidor também só aceita no dev, e só para ADMIN).
    var caixaTeste = $('caixaPerfilTeste');
    caixaTeste.hidden = CONFIG.ambiente !== 'dev' || CONFIG.simulado;
    $('chkPerfilTeste').checked = perfilTeste() === 'SECRETARIA';
    $('dicaLogin').textContent = CONFIG.simulado
      ? 'Servidor local com dados fictícios (npm run pwa). Nada aqui toca as planilhas reais.'
      : 'Use a sua conta Google cadastrada no sistema.';
    mensagem(msg || '', !!msg);
    if (CONFIG.simulado) botoesSimulados(); else iniciarGoogle(false);
  }

  return { mostrar: mostrar, renovar: renovar, sair: function () {
    if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
  } };
})();

document.addEventListener('change', function (ev) {
  if (ev.target && ev.target.id === 'chkPerfilTeste') {
    if (ev.target.checked) sessionStorage.setItem('jt_perfil_teste', 'SECRETARIA'); else sessionStorage.removeItem('jt_perfil_teste');
  }
});

/** Sai do app: apaga sessão (servidor e aparelho), cache e volta para o login. */
function sair(msg) {
  TRANSPORTE.logout();
  CACHE.limpar();
  clearTimeout(temporizadorPrecarga);
  ['jt_info', 'jt_sessao', 'jt_simulado_email'].forEach(function (k) { sessionStorage.removeItem(k); });
  LOGIN.sair();
  SESSAO = null;
  fecharModal();
  fecharGaveta();
  limpar($('conteudo'));
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  LOGIN.mostrar(typeof msg === 'string' ? msg : '');
}

// ---------------------------------------------------------------------------
// Entrada no app (com a tela de carregamento) e casca
// ---------------------------------------------------------------------------

function iniciais(nome) {
  var p = String(nome || '?').trim().split(/\s+/);
  return (p[0].charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
}

/** Mostra o app. novoLogin: veio do login agora (mostra a tela de carregamento até a 1ª tela ficar pronta). */
function entrarNoApp(info, novoLogin) {
  SESSAO = info;
  CACHE.limpar();
  $('telaLogin').hidden = true;
  $('app').hidden = false;
  $('appNome').textContent = info.appNome || 'Jardim Terapêutico';
  var selo = $('ambiente');
  selo.textContent = CONFIG.simulado ? 'SIMULADO' : info.ambiente === 'prod' ? '' : 'TESTE';
  selo.className = 'selo ' + (info.ambiente || 'dev');
  var perfil = rotuloPerfil(info.usuario.perfil) + (info.perfilTeste ? ' (teste)' : '');
  $('usuarioNome').textContent = info.usuario.nome;
  $('usuarioPerfil').textContent = perfil;
  $('subtitulo').textContent = info.usuario.nome.split(' ')[0] + ' · ' + perfil;
  ['avatar', 'avatarGaveta'].forEach(function (id) { $(id).textContent = iniciais(info.usuario.nome); });
  $('gavetaNome').textContent = info.usuario.nome;
  $('gavetaPerfil').textContent = perfil;
  montarMenus();

  var tela = $('telaCarga');
  if (novoLogin) {
    tela.hidden = false;
    tela.classList.remove('saindo');
    $('msgCarga').textContent = 'Carregando seus dados…';
  }
  var t0 = Date.now();
  aoTelaPronta.push(function () {
    registrarTempo('entrada: ' + (Date.now() - t0) + ' ms até a 1ª tela completa');
    tela.classList.add('saindo');
    setTimeout(function () { tela.hidden = true; }, 350);
    agendarPrecarga(50);
  });
  navegar();
}

// ---------------------------------------------------------------------------
// Service worker (casca offline), instalação e aviso de nova versão
// ---------------------------------------------------------------------------

var avisoInstalar = null;
window.addEventListener('beforeinstallprompt', function (ev) {
  ev.preventDefault();
  avisoInstalar = ev;
  Array.prototype.forEach.call(document.querySelectorAll('.btn-instalar'), function (b) { b.hidden = false; });
});
window.addEventListener('appinstalled', function () {
  avisoInstalar = null;
  Array.prototype.forEach.call(document.querySelectorAll('.btn-instalar'), function (b) { b.hidden = true; });
  avisar('App instalado.');
});
function instalar() {
  if (!avisoInstalar) return;
  avisoInstalar.prompt();
  avisoInstalar.userChoice.then(function () { avisoInstalar = null; });
}

function registrarServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  var local = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  // No computador de desenvolvimento só com ?sw=1 (senão o cache da casca atrapalha a edição).
  if (local && !/[?&]sw=1\b/.test(location.search)) return;
  navigator.serviceWorker.register('sw.js').then(function (reg) {
    if (reg.waiting && navigator.serviceWorker.controller) $('faixaVersao').hidden = false;
    reg.addEventListener('updatefound', function () {
      var novo = reg.installing;
      novo.addEventListener('statechange', function () {
        if (novo.state === 'installed' && navigator.serviceWorker.controller) $('faixaVersao').hidden = false;
      });
    });
    $('btnNovaVersao').addEventListener('click', function () {
      if (reg.waiting) reg.waiting.postMessage({ tipo: 'pular' });
    });
    setInterval(function () { reg.update().catch(function () {}); }, 30 * 60 * 1000);
  }).catch(function (e) { console.warn('Service worker não registrado', e); });
  var recarregando = false;
  navigator.serviceWorker.addEventListener('controllerchange', function () {
    if (recarregando) return;
    recarregando = true;
    location.reload();
  });
}

function atualizarConexao() {
  $('faixaOffline').hidden = navigator.onLine;
  if (navigator.onLine) REDE.erro = false;
  mostrarEstadoDados();
}

/** Chamado no fim do index.html. */
function iniciar() {
  $('btnSair').addEventListener('click', function () { sair(); });
  $('btnSairGaveta').addEventListener('click', function () { sair(); });
  $('estadoDados').addEventListener('click', atualizarAgora);
  $('veuGaveta').addEventListener('click', fecharGaveta);
  $('fecharGaveta').addEventListener('click', fecharGaveta);
  $('gavetaMenus').addEventListener('click', function (ev) { if (ev.target.closest('a')) fecharGaveta(); });
  Array.prototype.forEach.call(document.querySelectorAll('.btn-instalar'), function (b) { b.addEventListener('click', instalar); });
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  var instalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  $('dicaIos').hidden = !(ios && !instalado);

  // Mesma tela clicada de novo: recarrega (com dado do cache e atualização em segundo plano).
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('#menu a, #gavetaMenus a, #navInferior a');
    if (!a) return;
    ev.preventDefault();
    irPara(a.dataset.id);
  });
  window.addEventListener('hashchange', function () { navegar(); });
  window.addEventListener('online', atualizarConexao);
  window.addEventListener('offline', atualizarConexao);
  atualizarConexao();
  registrarServiceWorker();

  var info = null;
  try { info = JSON.parse(sessionStorage.getItem('jt_info') || 'null'); } catch (e) { info = null; }
  if (info && TRANSPORTE.temSessao()) entrarNoApp(info, false);
  else LOGIN.mostrar();
}
