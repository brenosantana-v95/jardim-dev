/* Tela funcionarios da PWA. Veio de src/ui/funcionarios.html (app antigo), com os ajustes da H2.
 * Regra: texto do servidor só via textContent/el() (nunca innerHTML). */
/* =========================================================================
 * Funcionários: lista com vínculo e serviços; ficha (ADMIN edita; a
 * secretária só consulta nome, vínculo, serviços e disponibilidade).
 * ========================================================================= */

var ROTULO_VINCULO = { FUNCIONARIO: 'Funcionário', ESTAGIARIO: 'Estagiário', PRESTADOR_SERVICO: 'Prestador de serviço' };
var ROTULO_DOC = { FICHA: 'Ficha cadastral', CONTRATO: 'Contrato de trabalho', TERMO_ESTAGIO: 'Termo de compromisso de estágio',
  CONTRATO_PRESTACAO: 'Contrato de prestação de serviço', RECIBO: 'Recibo de pagamento', OUTRO: 'Outro' };
var SOU_ADMIN = function () { return SESSAO.usuario.perfil === 'ADMIN'; };

// Ficha com endereço próprio: #funcionarios/<id> (ou #funcionarios/novo).
TELAS.funcionarios = function (c, param) {
  if (param === 'novo' && SOU_ADMIN()) fichaFuncionario(c, null);
  else if (param && param !== 'novo') fichaFuncionario(c, param);
  else listaFuncionarios(c);
};

function listaFuncionarios(c) {
  limpar(c).appendChild(el('h1', {}, 'Funcionários'));
  var filtro = el('select', {}, [el('option', { value: '' }, 'Todos os vínculos')].concat(Object.keys(ROTULO_VINCULO).map(function (k) { return el('option', { value: k }, ROTULO_VINCULO[k]); })));
  var inativos = el('input', { type: 'checkbox' });
  var corpo = el('div', { class: 'carregando' }, 'Carregando…');
  c.appendChild(el('div', { class: 'barra' }, [filtro, el('label', {}, [inativos, ' Mostrar inativos/desligados']), el('span', { class: 'espaco' }),
    SOU_ADMIN() ? el('button', { class: 'btn primario', onclick: function () { irPara('funcionarios/novo'); } }, '+ Novo funcionário') : el('span', { class: 'info' }, 'Somente leitura')]));
  c.appendChild(corpo);
  var dados = null;

  function desenhar() {
    var nomesS = {};
    dados.servicos.forEach(function (s) { nomesS[s.id] = s; });
    var lista = dados.funcs.filter(function (f) {
      return (!filtro.value || f.vinculo === filtro.value) && (inativos.checked || (f.ativo !== false && (f.status || 'ATIVO') === 'ATIVO'));
    }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
    limpar(corpo).className = '';
    if (!lista.length) { corpo.appendChild(el('div', { class: 'vazio' }, 'Nenhum funcionário.')); return; }
    corpo.appendChild(el('table', { class: 'tabela clicavel cartoes' }, [
      el('thead', {}, el('tr', {}, ['Nome', 'Vínculo', 'Função', 'Serviços em que atua', 'Situação'].map(function (h) { return el('th', {}, h); }))),
      el('tbody', {}, lista.map(function (f) {
        return el('tr', { class: f.ativo === false || (f.status && f.status !== 'ATIVO') ? 'inativo' : '', onclick: function () { irPara('funcionarios/' + encodeURIComponent(f.id)); } }, [
          el('td', { class: 'titulo-cartao' }, f.nome), el('td', { 'data-rotulo': 'Vínculo' }, el('span', { class: 'etiqueta' }, ROTULO_VINCULO[f.vinculo] || f.vinculo)), el('td', { 'data-rotulo': 'Função' }, f.funcao || ''),
          el('td', { 'data-rotulo': 'Serviços' }, (f.servicos || []).map(function (id) {
            var s = nomesS[id];
            return s ? el('span', { class: 'etiqueta', style: 'margin:1px' }, s.nome) : null;
          })),
          el('td', { 'data-rotulo': 'Situação' }, f.status || 'ATIVO')
        ]);
      }))
    ]));
  }
  filtro.addEventListener('change', desenhar);
  inativos.addEventListener('change', desenhar);
  Promise.all([api('apiFuncionariosLista'), api('apiListar', 'Servicos', { incluirInativos: true })])
    .then(function (r) { dados = { funcs: r[0], servicos: r[1] }; desenhar(); })
    .catch(function (e) { erroNaTela(corpo, e); });
}

function fichaFuncionario(c, id) {
  limpar(c).appendChild(el('div', { class: 'carregando' }, 'Carregando…'));
  var reqs = [api('apiEsquema', 'Funcionarios'), api('apiListar', 'Servicos'), api('apiListar', 'Especialidades'),
    id ? api('apiFuncionarioFicha', id) : Promise.resolve(null),
    SOU_ADMIN() ? api('apiEsquema', 'FuncionariosFicha') : Promise.resolve(null)];
  Promise.all(reqs).then(function (r) { montarFichaFuncionario(c, id, r[0], r[1], r[2], r[3], r[4]); })
    .catch(function (e) { erroNaTela(c, e); });
}

function montarFichaFuncionario(c, id, esqF, servicos, especialidades, dados, esqFicha) {
  var admin = SOU_ADMIN();
  var f = dados ? dados.funcionario : { status: 'ATIVO' };
  limpar(c);
  var caixa = el('div', { class: 'erros', hidden: true });
  var salvar = admin ? el('button', { class: 'btn primario' }, 'Salvar') : null;
  c.appendChild(el('div', { class: 'barra' }, [
    el('button', { class: 'btn', onclick: function () { irPara('funcionarios'); } }, '← Funcionários'),
    el('h1', { style: 'margin:0 0 0 8px' }, dados ? f.nome : 'Novo funcionário'),
    el('span', { class: 'espaco' }), admin ? salvar : el('span', { class: 'info' }, 'Somente leitura')
  ]));
  c.appendChild(caixa);

  var basico = blocoCampos(esqF.campos, f, {}, null, !admin);
  var fichaBloco = null;
  if (admin && esqFicha) {
    var camposFicha = esqFicha.campos.filter(function (x) { return x.chave !== 'funcionario_id'; });
    fichaBloco = blocoCampos(camposFicha, (dados && dados.ficha) || {}, {}, function () { return { vinculo: basico.valores().vinculo }; });
    basico.no.addEventListener('change', fichaBloco.atualizar);
  }
  c.appendChild(el('div', { class: 'cartao' }, [el('h2', { style: 'margin-top:0' }, 'Cadastro'), basico.no,
    fichaBloco ? el('div', {}, [el('h2', {}, 'Ficha cadastral (só o(a) administrador(a) vê)'), fichaBloco.no]) : null]));

  // Serviços em que atua → especialidades derivadas
  var selServ = seletorServicos(servicos, especialidades, dados ? dados.servicos : [], !admin);
  c.appendChild(el('div', { class: 'cartao' }, [el('h2', { style: 'margin-top:0' }, 'Serviços em que atua'),
    el('p', { class: 'info' }, 'É daqui que a agenda tira a lista de terapeutas de cada serviço. As especialidades do funcionário são as dos serviços marcados.'), selServ.no]));

  // Disponibilidade semanal
  var linhasDisp = el('div');
  function linhaDisp(d) {
    var dia = el('select', { disabled: !admin }, DIAS_SEMANA.map(function (n, i) { return el('option', { value: String(i), selected: String(d.dia_semana) === String(i) }, n); }));
    var ini = el('input', { type: 'time', value: d.hora_inicio || '08:00', disabled: !admin });
    var fim = el('input', { type: 'time', value: d.hora_fim || '12:00', disabled: !admin });
    var linha = el('div', { class: 'barra linha-disp' }, [dia, ini, ' até ', fim,
      admin ? el('button', { class: 'btn perigo', onclick: function () { linha.remove(); } }, 'Remover') : null]);
    linha._valor = function () { return { dia_semana: dia.value, hora_inicio: ini.value, hora_fim: fim.value }; };
    linhasDisp.appendChild(linha);
  }
  ((dados && dados.disponibilidades) || []).sort(function (a, b) { return (a.dia_semana + a.hora_inicio) < (b.dia_semana + b.hora_inicio) ? -1 : 1; }).forEach(linhaDisp);
  c.appendChild(el('div', { class: 'cartao' }, [el('h2', { style: 'margin-top:0' }, 'Disponibilidade semanal'),
    el('p', { class: 'info' }, 'Vários blocos por dia são permitidos (ex.: 08:00–12:00 e 14:00–18:00).'), linhasDisp,
    admin ? el('button', { class: 'btn', onclick: function () { linhaDisp({ dia_semana: '1' }); } }, '+ Bloco de horário') : null]));

  // Bloqueios
  if (dados) c.appendChild(blocoBloqueios(id, dados.bloqueios, admin, function () { fichaFuncionario(c, id); }));

  // Documentos (ADMIN)
  if (dados && admin) c.appendChild(blocoDocsFuncionario(id, dados, function () { fichaFuncionario(c, id); }));

  if (salvar) salvar.addEventListener('click', function () {
    caixa.hidden = true;
    salvar.disabled = true;
    api('apiFuncionarioSalvar', {
      funcionario: Object.assign(basico.valores(), id ? { id: id } : {}),
      ficha: fichaBloco ? fichaBloco.valores() : {},
      servicos: selServ.valores(),
      disponibilidades: Array.prototype.map.call(linhasDisp.children, function (l) { return l._valor(); })
    }).then(function (r) { avisar('Funcionário salvo.'); if (id) fichaFuncionario(c, r.id); else irPara('funcionarios/' + encodeURIComponent(r.id)); })
      .catch(function (e) { salvar.disabled = false; caixa.textContent = e.message; caixa.hidden = false; window.scrollTo(0, 0); });
  });
}

function blocoBloqueios(funcId, bloqueios, admin, aoMudar) {
  var ini = el('input', { type: 'datetime-local' });
  var fim = el('input', { type: 'datetime-local' });
  var motivo = el('input', { type: 'text', placeholder: 'Motivo (férias, folga…)' });
  return el('div', { class: 'cartao' }, [
    el('h2', { style: 'margin-top:0' }, 'Bloqueios (férias, folgas)'),
    bloqueios.length ? el('table', { class: 'tabela' }, el('tbody', {}, bloqueios.map(function (b) {
      return el('tr', {}, [el('td', {}, formatarDataHora(b.inicio) + ' → ' + formatarDataHora(b.fim)), el('td', {}, b.motivo || ''),
        el('td', { class: 'acoes' }, admin ? el('button', { class: 'btn perigo', onclick: function () {
          if (confirm('Remover este bloqueio?')) api('apiDefinirAtivo', 'Bloqueios', b.id, false).then(aoMudar).catch(function (e) { avisar(e.message, true); });
        } }, 'Remover') : '')]);
    }))) : el('p', { class: 'info' }, 'Nenhum bloqueio.'),
    admin ? el('div', { class: 'barra', style: 'margin-top:10px' }, [ini, ' até ', fim, motivo, el('button', { class: 'btn primario', onclick: function () {
      api('apiBloqueioSalvar', { tipo: 'FUNCIONARIO', ref_id: funcId, inicio: ini.value, fim: fim.value, motivo: motivo.value })
        .then(function () { avisar('Bloqueio salvo.'); aoMudar(); }).catch(function (e) { avisar(e.message, true); });
    } }, 'Adicionar')]) : null
  ]);
}

function blocoDocsFuncionario(id, dados, aoMudar) {
  var tipo = el('select', {}, Object.keys(ROTULO_DOC).map(function (k) { return el('option', { value: k }, ROTULO_DOC[k]); }));
  var comp = el('input', { type: 'month', title: 'Competência (para recibos)' });
  var arq = el('input', { type: 'file', accept: 'application/pdf,image/jpeg,image/png' });
  var enviar = el('button', { class: 'btn primario', onclick: function () {
    if (!arq.files[0]) return avisar('Escolha um arquivo.', true);
    enviar.disabled = true;
    lerArquivo(arq.files[0]).then(function (f) {
      return api('apiFuncionarioDocEnviar', id, Object.assign(f, { tipo: tipo.value, competencia: comp.value }));
    }).then(function () { avisar('Documento enviado.'); aoMudar(); })
      .catch(function (e) { enviar.disabled = false; avisar(e.message, true); });
  } }, 'Enviar');
  return el('div', { class: 'cartao' }, [
    el('h2', { style: 'margin-top:0' }, 'Documentos (pasta ADMIN – só o(a) administrador(a))'),
    el('div', { class: 'barra' }, (dados.checklist || []).map(function (i) {
      return el('span', { class: 'etiqueta' + (i.ok ? '' : ' alerta') }, (i.ok ? '✓ ' : '✗ ') + ROTULO_DOC[i.item] + (i.quantidade ? ' (' + i.quantidade + ')' : ''));
    })),
    dados.docs.length ? el('table', { class: 'tabela' }, el('tbody', {}, dados.docs.map(function (d) {
      return el('tr', {}, [el('td', {}, ROTULO_DOC[d.tipo] || d.tipo), el('td', {}, d.competencia || ''), el('td', {}, d.nome_arquivo),
        el('td', { class: 'acoes' }, el('button', { class: 'btn', onclick: function () { abrirArquivo('FuncionarioDocs', d.id); } }, 'Abrir'))]);
    }))) : el('p', { class: 'info' }, 'Nenhum documento.'),
    el('div', { class: 'barra', style: 'margin-top:10px' }, [tipo, comp, arq, enviar])
  ]);
}
