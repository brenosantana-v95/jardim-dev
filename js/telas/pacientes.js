/* Tela pacientes da PWA. Veio de src/ui/pacientes.html (app antigo), com os ajustes da H2.
 * Regra: texto do servidor só via textContent/el() (nunca innerHTML). */
/* =========================================================================
 * Pacientes: lista, ficha (Ficha de informações essenciais), contatos,
 * autorizados com foto, serviços atendidos, resumo semanal e documentos.
 * ========================================================================= */

var TIPOS_CONTATO = [
  { valor: 'RESPONSAVEL', titulo: 'Responsáveis', botao: '+ Responsável' },
  { valor: 'EMERGENCIA', titulo: 'Contatos de emergência', botao: '+ Contato de emergência' },
  { valor: 'AUTORIZADO_RETIRADA', titulo: 'Autorizados a retirar (máx. 3, com foto e RG ou CPF)', botao: '+ Autorizado' }
];

// Ficha com endereço próprio: #pacientes/<id> (ou #pacientes/novo). O botão Voltar do celular funciona.
TELAS.pacientes = function (c, param) {
  if (param === 'novo') fichaPaciente(c, null);
  else if (param) fichaPaciente(c, param);
  else listaPacientes(c);
};

/** Vai para o menu Pacientes já com a ficha aberta (ex.: aniversários da Início). */
function abrirFichaPaciente(id) {
  irPara('pacientes/' + encodeURIComponent(id));
}

var buscaPacientes = '';

function listaPacientes(c) {
  limpar(c).appendChild(el('h1', {}, 'Pacientes'));
  var busca = el('input', { type: 'search', placeholder: 'Buscar por nome, matrícula ou responsável…', class: 'busca' });
  var inativos = el('input', { type: 'checkbox' });
  var corpo = el('div', { class: 'carregando' }, 'Carregando…');
  c.appendChild(el('div', { class: 'barra' }, [busca, el('label', {}, [inativos, ' Mostrar inativos']), el('span', { class: 'espaco' }),
    el('button', { class: 'btn primario', onclick: function () { irPara('pacientes/novo'); } }, '+ Novo paciente')]));
  c.appendChild(corpo);
  var todos = [];

  function desenhar() {
    var t = busca.value.trim().toLowerCase();
    var lista = todos.filter(function (p) {
      return (inativos.checked || (p.ativo !== false && p.status !== 'INATIVO')) &&
        (!t || [p.nome, p.matricula, p.responsavel].join(' ').toLowerCase().indexOf(t) >= 0);
    }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
    limpar(corpo).className = '';
    if (!lista.length) { corpo.appendChild(el('div', { class: 'vazio' }, 'Nenhum paciente.')); return; }
    corpo.appendChild(el('table', { class: 'tabela clicavel cartoes' }, [
      el('thead', {}, el('tr', {}, ['Nome', 'Idade', 'Responsável', 'Telefone', 'Situação'].map(function (h) { return el('th', {}, h); }))),
      el('tbody', {}, lista.map(function (p) {
        return el('tr', { class: p.ativo === false || p.status === 'INATIVO' ? 'inativo' : '', onclick: function (ev) { if (!ev.target.closest('a')) abrirFichaPaciente(p.id); } }, [
          el('td', { class: 'titulo-cartao' }, p.nome), el('td', { 'data-rotulo': 'Idade' }, p.idade === null ? '' : p.idade + ' anos' + (p.idade < 18 ? ' (menor)' : '')),
          el('td', { 'data-rotulo': 'Responsável' }, p.responsavel), el('td', { 'data-rotulo': 'Telefone' }, telefoneLink(p.telefone)),
          el('td', { 'data-rotulo': 'Situação' }, p.status === 'INATIVO' ? 'Inativo' : 'Ativo')
        ]);
      }))
    ]));
  }
  busca.value = buscaPacientes;
  busca.addEventListener('input', function () { buscaPacientes = busca.value; desenhar(); });
  inativos.addEventListener('change', desenhar);
  api('apiPacientesLista').then(function (l) { todos = l; desenhar(); }).catch(function (e) { erroNaTela(corpo, e); });
}

/** Ficha do paciente (id = null para novo). */
function fichaPaciente(c, id) {
  limpar(c).appendChild(el('div', { class: 'carregando' }, 'Carregando ficha…'));
  Promise.all([
    api('apiEsquema', 'Pacientes'), api('apiEsquema', 'Contatos'),
    api('apiListar', 'Servicos'), api('apiListar', 'Especialidades'),
    id ? api('apiPacienteFicha', id) : Promise.resolve(null)
  ]).then(function (r) { montarFicha(c, id, r[0], r[1], r[2], r[3], r[4]); })
    .catch(function (e) { erroNaTela(c, e); });
}

function montarFicha(c, id, esqP, esqC, servicos, especialidades, ficha) {
  var p = ficha ? ficha.paciente : { status: 'ATIVO' };
  limpar(c);
  var caixa = el('div', { class: 'erros', hidden: true });
  var salvar = el('button', { class: 'btn primario' }, 'Salvar ficha');
  c.appendChild(el('div', { class: 'barra' }, [
    el('button', { class: 'btn', onclick: function () { irPara('pacientes'); } }, '← Pacientes'),
    el('h1', { style: 'margin:0 0 0 8px' }, ficha ? p.nome : 'Novo paciente'),
    ficha && ficha.idade !== null ? el('span', { class: 'etiqueta' }, ficha.idade + ' anos' + (ficha.idade < 18 ? ' · menor de idade' : '')) : null,
    el('span', { class: 'espaco' }),
    ficha ? el('button', { class: 'btn', onclick: function () {
      api('apiAgendaOpcoes').then(function (o) { novoAgendamento(o, { paciente_id: id }, function () { fichaPaciente(c, id); }); });
    } }, '+ Agendar') : null,
    salvar
  ]));
  c.appendChild(caixa);

  // Topo: semana + serviços atendidos (só para paciente existente)
  if (ficha) {
    var topo = el('div', { class: 'topo-ficha' });
    var semana = el('div', { class: 'cartao imprimivel', id: 'semana' });
    topo.appendChild(semana);
    topo.appendChild(blocoServicosAtendidos(ficha.servicos, servicos, especialidades));
    c.appendChild(topo);
    blocoSemana(semana, id, p.nome, segundaDe(hojeIso()), function () { fichaPaciente(c, id); });
  }

  // Dados da ficha
  var dados = blocoCampos(esqP.campos, p, {});
  c.appendChild(el('div', { class: 'cartao' }, [el('h2', { style: 'margin-top:0' }, 'Ficha de informações essenciais'), dados.no]));

  // Serviços atendidos (seleção)
  var marcados = ficha ? ficha.servicos.map(function (s) { return s.servico_id; }) : [];
  var selServ = seletorServicos(servicos, especialidades, marcados);
  c.appendChild(el('div', { class: 'cartao' }, [el('h2', { style: 'margin-top:0' }, 'Serviços que a clínica atende para o paciente'), selServ.no]));

  // Contatos
  var editores = [];
  var cartaoContatos = el('div', { class: 'cartao' }, el('h2', { style: 'margin-top:0' }, 'Contatos'));
  TIPOS_CONTATO.forEach(function (t) {
    var lista = el('div', { class: 'lista-contatos' });
    var add = el('button', { class: 'btn', onclick: function () {
      if (t.valor === 'AUTORIZADO_RETIRADA' && editores.filter(function (e) { return e.tipo === t.valor && !e.removido; }).length >= 3) {
        avisar('No máximo 3 autorizados.', true);
        return;
      }
      adicionar(t.valor, {}, lista);
    } }, t.botao);
    cartaoContatos.appendChild(el('h3', { class: 'titulo-grupo' }, t.titulo));
    cartaoContatos.appendChild(lista);
    cartaoContatos.appendChild(add);
    (ficha ? ficha.contatos : []).filter(function (ct) { return ct.tipo === t.valor; }).forEach(function (ct) { adicionar(t.valor, ct, lista); });
  });
  c.appendChild(cartaoContatos);

  function adicionar(tipo, ct, lista) {
    var campos = esqC.campos.filter(function (x) { return ['paciente_id', 'tipo', 'ordem'].indexOf(x.chave) < 0; });
    var reg = Object.assign({}, ct, { tipo: tipo });
    var bloco = blocoCampos(campos, reg, {}, function () { return { tipo: tipo }; });
    var ed = { id: ct.id || '', tipo: tipo, bloco: bloco, foto: null, removido: false };
    var extras = [];
    if (tipo === 'AUTORIZADO_RETIRADA') {
      var preview = el('div', { class: 'foto-preview' }, ct.foto_file_id
        ? el('button', { class: 'btn', onclick: function () { abrirArquivo('Contatos', ct.id, 'foto_file_id'); } }, '📷 Ver foto atual')
        : el('span', { class: 'alerta-txt' }, 'Sem foto'));
      var arq = el('input', { type: 'file', accept: 'image/*', onchange: function () {
        if (!arq.files[0]) return;
        reduzirFoto(arq.files[0]).then(function (f) {
          ed.foto = f;
          limpar(preview).appendChild(el('img', { src: f.preview, alt: 'Foto do autorizado' }));
        }).catch(function (e) { avisar(e.message, true); });
      } });
      extras.push(el('div', { class: 'campo largo' }, [el('label', {}, 'Foto (obrigatória) – será reduzida antes do envio'), arq, preview]));
    }
    var card = el('div', { class: 'contato' }, [
      bloco.no,
      el('div', { class: 'grade-campos' }, extras),
      el('div', { class: 'rodape-form' }, el('button', { class: 'btn perigo', onclick: function () {
        ed.removido = true;
        card.remove();
      } }, 'Remover contato'))
    ]);
    lista.appendChild(card);
    editores.push(ed);
  }

  // Documentos (paciente já salvo)
  if (ficha) c.appendChild(blocoDocumentosPaciente(id, ficha.docs, function () { fichaPaciente(c, id); }));

  salvar.addEventListener('click', function () {
    caixa.hidden = true;
    salvar.disabled = true;
    var payload = {
      paciente: Object.assign(dados.valores(), id ? { id: id } : {}),
      servicos: selServ.valores(),
      contatos: editores.filter(function (e) { return !e.removido; }).map(function (e) {
        return Object.assign(e.bloco.valores(), { id: e.id, tipo: e.tipo }, e.foto ? { foto: { nome: e.foto.nome, mime: e.foto.mime, base64: e.foto.base64 } } : {});
      })
    };
    api('apiPacienteSalvar', payload).then(function (r) {
      avisar('Ficha salva.');
      if (id) fichaPaciente(c, r.id); else irPara('pacientes/' + encodeURIComponent(r.id));
    }).catch(function (e) {
      salvar.disabled = false;
      caixa.textContent = e.message;
      caixa.hidden = false;
      window.scrollTo(0, 0);
    });
  });
}

/** Bloco "Semana" (§7.12) com navegação e impressão. */
function blocoSemana(no, pacienteId, nomePaciente, segunda, aoMudar) {
  limpar(no).appendChild(el('div', { class: 'carregando' }, 'Carregando semana…'));
  api('apiResumoSemanal', pacienteId, segunda).then(function (r) {
    limpar(no);
    no.appendChild(el('div', { class: 'barra nao-imprimir' }, [
      el('h2', { style: 'margin:0' }, 'Semana'),
      el('button', { class: 'btn', onclick: function () { blocoSemana(no, pacienteId, nomePaciente, somarDiasIso(r.segunda, -7), aoMudar); } }, '◀'),
      el('button', { class: 'btn', onclick: function () { blocoSemana(no, pacienteId, nomePaciente, segundaDe(hojeIso()), aoMudar); } }, 'Hoje'),
      el('button', { class: 'btn', onclick: function () { blocoSemana(no, pacienteId, nomePaciente, somarDiasIso(r.segunda, 7), aoMudar); } }, '▶'),
      el('span', { class: 'info' }, dataBr(r.segunda) + ' a ' + dataBr(r.domingo)),
      el('span', { class: 'espaco' }),
      el('span', { class: 'etiqueta' }, r.totalAtivas + ' sessão(ões) ativa(s)'),
      el('button', { class: 'btn', onclick: function () { window.print(); } }, '🖨 Imprimir')
    ]));
    no.appendChild(el('div', { class: 'so-imprimir' }, [
      el('h2', {}, 'Jardim Terapêutico – Atendimentos da semana'),
      el('p', {}, nomePaciente + ' · ' + dataBr(r.segunda) + ' a ' + dataBr(r.domingo) + '/' + r.domingo.slice(0, 4))
    ]));
    no.appendChild(el('div', { class: 'semana-grade' }, r.dias.map(function (d) {
      return el('div', { class: 'semana-dia' }, [
        el('div', { class: 'cab-coluna' }, DIAS_SEMANA[d.diaSemana].slice(0, 3) + ' ' + dataBr(d.data)),
        d.itens.length ? el('div', {}, d.itens.map(function (a) {
          var card = cartaoAtendimento(a, function (x) { abrirAcoesAtendimento(x, aoMudar); }, { semPaciente: true });
          if (a.status !== 'AGENDADO' && a.status !== 'PRESENTE') card.classList.add('nao-imprimir');
          return card;
        })) : el('div', { class: 'info vazio-col' }, '—')
      ]);
    })));
  }).catch(function (e) { erroNaTela(no, e); });
}

/** Bloco "Serviços atendidos" (§7.13): agenda ativa e terapeuta atual. */
function blocoServicosAtendidos(lista, servicos, especialidades) {
  var nomesS = {}, coresS = {}, espS = {}, nomesE = {};
  servicos.forEach(function (s) { nomesS[s.id] = s.nome; coresS[s.id] = s.cor; espS[s.id] = s.especialidade_id; });
  especialidades.forEach(function (e) { nomesE[e.id] = e.nome; });
  var no = el('div', { class: 'cartao' }, el('h2', { style: 'margin-top:0' }, 'Serviços atendidos'));
  if (!lista.length) no.appendChild(el('div', { class: 'info' }, 'Nenhum serviço cadastrado na ficha.'));
  var funcs = {};
  var itens = el('div');
  no.appendChild(itens);
  api('apiAgendaOpcoes').then(function (o) {
    o.funcionarios.forEach(function (f) { funcs[f.id] = f.nome; });
    lista.forEach(function (s) {
      itens.appendChild(el('div', { class: 'servico-ficha' }, [
        el('span', { class: 'cor', style: 'background:' + (/^#[0-9a-f]{6}$/i.test(coresS[s.servico_id] || '') ? coresS[s.servico_id] : '#ccc') }), ' ',
        el('b', {}, nomesS[s.servico_id] || '—'), el('span', { class: 'info' }, ' · ' + (nomesE[espS[s.servico_id]] || '')),
        el('div', { class: 'info' }, s.agendaAtiva
          ? 'Agenda ativa · ' + (funcs[s.terapeutaAtual] || '—') + ' · próximo ' + dataBr(s.proximo) + ' ' + hora(s.proximo)
          : 'Sem agenda')
      ]));
    });
  }).catch(function () {});
  return no;
}

function blocoDocumentosPaciente(id, docs, aoMudar) {
  var tipo = el('select', {}, [
    el('option', { value: 'TERMO_CONSENTIMENTO' }, 'Termo de consentimento (LGPD)'),
    el('option', { value: 'DOCUMENTO' }, 'Documento'), el('option', { value: 'OUTRO' }, 'Outro')]);
  var arq = el('input', { type: 'file', accept: 'application/pdf,image/jpeg,image/png' });
  var enviar = el('button', { class: 'btn primario', onclick: function () {
    if (!arq.files[0]) return avisar('Escolha um arquivo.', true);
    enviar.disabled = true;
    lerArquivo(arq.files[0]).then(function (f) {
      return api('apiPacienteDocEnviar', id, Object.assign(f, { tipo: tipo.value }));
    }).then(function () { avisar('Documento enviado.'); aoMudar(); })
      .catch(function (e) { enviar.disabled = false; avisar(e.message, true); });
  } }, 'Enviar');
  var temTermo = docs.some(function (d) { return d.tipo === 'TERMO_CONSENTIMENTO'; });
  return el('div', { class: 'cartao' }, [
    el('h2', { style: 'margin-top:0' }, 'Documentos'),
    temTermo ? null : el('p', { class: 'alerta-txt' }, '⚠ Falta o termo de consentimento (LGPD).'),
    docs.length ? el('table', { class: 'tabela' }, el('tbody', {}, docs.map(function (d) {
      return el('tr', {}, [el('td', {}, d.tipo === 'TERMO_CONSENTIMENTO' ? 'Termo de consentimento' : d.tipo === 'DOCUMENTO' ? 'Documento' : 'Outro'),
        el('td', {}, d.nome_arquivo), el('td', {}, formatarDataHora(d.criado_em)),
        el('td', { class: 'acoes' }, el('button', { class: 'btn', onclick: function () { abrirArquivo('PacienteDocs', d.id); } }, 'Abrir'))]);
    }))) : el('p', { class: 'info' }, 'Nenhum documento.'),
    el('div', { class: 'barra', style: 'margin-top:10px' }, [tipo, arq, enviar, el('small', { class: 'info' }, 'PDF, JPG ou PNG até 10 MB')])
  ]);
}
