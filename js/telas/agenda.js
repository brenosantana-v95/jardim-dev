/* Tela agenda da PWA. Veio de src/ui/agenda.html (app antigo), com os ajustes da H2.
 * Regra: texto do servidor só via textContent/el() (nunca innerHTML). */
/* =========================================================================
 * Agenda: visão semana/dia, novo agendamento e ações do atendimento.
 * ========================================================================= */

var ROTULO_STATUS = {
  AGENDADO: 'Agendado', PRESENTE: 'Presente', FALTA_JUSTIFICADA: 'Falta justificada',
  FALTA: 'Falta', CANCELADO: 'Cancelado', REMARCADO: 'Remarcado'
};
var ICONE_STATUS = { AGENDADO: '🕒', PRESENTE: '✅', FALTA_JUSTIFICADA: '📝', FALTA: '❌', CANCELADO: '⛔', REMARCADO: '↪' };

/** Cartão de um atendimento (usado na agenda e no resumo semanal da ficha). */
function cartaoAtendimento(a, aoClicar, opcoes) {
  opcoes = opcoes || {};
  var inativo = a.status === 'CANCELADO' || a.status === 'REMARCADO';
  var cor = /^#[0-9a-f]{6}$/i.test(a.cor || '') ? a.cor : '#78909c';
  return el('button', {
    class: 'cartao-at' + (inativo ? ' inativo' : '') + (a.sync_status === 'ERRO' ? ' erro-sync' : ''),
    style: 'border-left-color:' + cor, type: 'button', title: ROTULO_STATUS[a.status] || a.status,
    onclick: function () { aoClicar(a); }
  }, [
    el('div', { class: 'linha1' }, [el('b', {}, hora(a.inicio) + '–' + hora(a.fim)), ' ', ICONE_STATUS[a.status] || '', a.sync_status === 'ERRO' ? ' ⚠' : '']),
    el('div', {}, a.servico),
    opcoes.semPaciente ? null : el('div', { class: 'info' }, a.paciente),
    el('div', { class: 'info' }, a.terapeuta + ' · ' + a.espaco)
  ]);
}

/** Modal com as ações de registro (§7.4). aoMudar() recarrega quem chamou. */
function abrirAcoesAtendimento(a, aoMudar) {
  var obs = el('textarea', { placeholder: 'Observação / motivo (opcional)', rows: 2 });
  var caixa = el('div', { class: 'erros', hidden: true });
  function feito(msg) { fecharModal(); avisar(msg); aoMudar(); }
  function falhou(e) { caixa.textContent = e.message; caixa.hidden = false; }
  function status(st) {
    return function () { api('apiAtendimentoStatus', a.id, st, obs.value).then(function () { feito('Registrado: ' + ROTULO_STATUS[st] + '.'); }).catch(falhou); };
  }
  var ativo = a.status !== 'CANCELADO' && a.status !== 'REMARCADO';
  var botoes = [];
  if (ativo) {
    if (a.status !== 'PRESENTE') botoes.push(el('button', { class: 'btn primario', onclick: status('PRESENTE') }, '✅ Presente'));
    if (a.status !== 'FALTA_JUSTIFICADA') botoes.push(el('button', { class: 'btn', onclick: status('FALTA_JUSTIFICADA') }, '📝 Falta justificada'));
    if (a.status !== 'FALTA') botoes.push(el('button', { class: 'btn', onclick: status('FALTA') }, '❌ Falta'));
    if (a.status !== 'AGENDADO') botoes.push(el('button', { class: 'btn', onclick: status('AGENDADO') }, '↩ Voltar para agendado'));
    if (a.status === 'AGENDADO') {
      botoes.push(el('button', { class: 'btn', onclick: function () { formRemarcar(a, aoMudar); } }, '↪ Remarcar'));
      botoes.push(el('button', { class: 'btn perigo', onclick: function () {
        if (confirm('Cancelar este atendimento? A família e o terapeuta convidados recebem o cancelamento.')) status('CANCELADO')();
      } }, '⛔ Cancelar'));
      botoes.push(el('button', { class: 'btn perigo', onclick: function () {
        if (!confirm('Cancelar ESTE e TODOS OS PRÓXIMOS atendimentos desta série?')) return;
        api('apiSerieCancelarDaqui', a.id, obs.value).then(function (r) { feito(r.cancelados + ' atendimento(s) cancelado(s).'); }).catch(falhou);
      } }, '⛔ Cancelar este e os próximos'));
    }
  }
  if (a.sync_status && a.sync_status !== 'OK') {
    botoes.push(el('button', { class: 'btn', onclick: function () {
      api('apiRessincronizar', a.id).then(function (r) { feito(r.sync === 'OK' ? 'Sincronizado com o Google Agenda.' : 'Ainda com erro na agenda.'); }).catch(falhou);
    } }, '🔄 Sincronizar de novo'));
  }
  abrirModal([
    el('h2', {}, a.servico + ' – ' + a.paciente),
    el('p', {}, [DIAS_SEMANA[diaSemanaIso(a.inicio.slice(0, 10))] + ', ' + dataBr(a.inicio) + ' · ' + hora(a.inicio) + '–' + hora(a.fim)]),
    el('p', { class: 'info' }, a.terapeuta + ' · ' + a.espaco),
    el('p', {}, [el('span', { class: 'etiqueta' }, (ICONE_STATUS[a.status] || '') + ' ' + (ROTULO_STATUS[a.status] || a.status)),
      a.sync_status === 'ERRO' ? el('span', { class: 'etiqueta alerta' }, '⚠ Não sincronizado com o Google Agenda') : null]),
    a.registrado_por ? el('p', { class: 'info' }, 'Último registro: ' + a.registrado_por + ' em ' + formatarDataHora(a.registrado_em)) : null,
    a.motivo ? el('p', { class: 'info' }, 'Motivo: ' + a.motivo) : null,
    a.observacao ? el('p', { class: 'info' }, 'Observação: ' + a.observacao) : null,
    caixa,
    ativo ? el('div', { class: 'campo' }, obs) : null,
    el('div', { class: 'barra' }, botoes),
    el('div', { class: 'rodape-form' }, el('button', { class: 'btn', onclick: fecharModal }, 'Fechar'))
  ]);
}

function formRemarcar(a, aoMudar) {
  var data = el('input', { type: 'date', value: a.inicio.slice(0, 10) });
  var horaI = el('input', { type: 'time', value: hora(a.inicio) });
  var motivo = el('input', { type: 'text', placeholder: 'Motivo da remarcação' });
  var caixa = el('div', { class: 'erros', hidden: true });
  var sug = el('div');
  var botao = el('button', { class: 'btn primario', onclick: function () { enviar(); } }, 'Remarcar');
  function enviar() {
    caixa.hidden = true;
    botao.disabled = true;
    botao.textContent = 'Remarcando…';
    api('apiAtendimentoRemarcar', a.id, { data: data.value, hora: horaI.value, motivo: motivo.value }).then(function (r) {
      fecharModal();
      avisar(r.sync === 'OK' ? 'Remarcado.' : 'Remarcado, mas a agenda não sincronizou: use "Sincronizar de novo".', r.sync !== 'OK');
      aoMudar();
    }).catch(function (e) {
      botao.disabled = false;
      botao.textContent = 'Remarcar';
      caixa.textContent = e.message;
      caixa.hidden = false;
      if (e.codigo === 'CONFLITO') {
        limpar(sug).appendChild(el('div', { class: 'info' }, 'Procurando horários livres…'));
        api('apiAgendaVerificar', { paciente_id: a.paciente_id, servico_id: a.servico_id, funcionario_id: a.funcionario_id, espaco_id: a.espaco_id,
          data_inicio: data.value, hora_inicio: horaI.value, frequencia: 'UNICA' }).then(function (v) {
          limpar(sug);
          if (v.sugestoes.length) sug.appendChild(el('div', { class: 'barra' }, ['Livres: '].concat(v.sugestoes.map(function (s) {
            return el('button', { class: 'btn', onclick: function () { data.value = s.inicio.slice(0, 10); horaI.value = hora(s.inicio); } }, dataBr(s.inicio) + ' ' + hora(s.inicio));
          }))));
        }).catch(function () { limpar(sug); });
      }
    });
  }
  abrirModal([
    el('h2', {}, 'Remarcar – ' + a.paciente),
    el('p', { class: 'info' }, 'Atual: ' + dataBr(a.inicio) + ' ' + hora(a.inicio) + ' com ' + a.terapeuta + ' (' + a.espaco + ')'),
    caixa,
    el('div', { class: 'grade-campos' }, [
      el('div', { class: 'campo' }, [el('label', {}, 'Nova data'), data]),
      el('div', { class: 'campo' }, [el('label', {}, 'Novo horário'), horaI]),
      el('div', { class: 'campo largo' }, [el('label', {}, 'Motivo'), motivo])
    ]),
    sug,
    el('div', { class: 'rodape-form' }, [el('button', { class: 'btn', onclick: fecharModal }, 'Voltar'), botao])
  ]);
}

// ---------------------------------------------------------------------------
// Novo agendamento: paciente → serviço → terapeuta → espaço → data/hora/recorrência
// ---------------------------------------------------------------------------

function novoAgendamento(opc, preset, aoAgendar) {
  preset = preset || {};
  function sel(nome, itens, vazio) {
    return el('select', { name: nome }, [el('option', { value: '' }, vazio)].concat(itens.map(function (i) { return el('option', { value: i.id }, i.nome); })));
  }
  var f = {
    paciente: sel('paciente', opc.pacientes.slice().sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); }), '— paciente —'),
    servico: el('select', { name: 'servico' }),
    terapeuta: el('select', { name: 'terapeuta' }),
    espaco: sel('espaco', opc.espacos, '— espaço —'),
    data: el('input', { type: 'date', value: preset.data || hojeIso() }),
    hora: el('input', { type: 'time', value: preset.hora || '' }),
    duracao: el('input', { type: 'number', min: 5, max: 480, step: 5, placeholder: 'min' }),
    freq: el('select', {}, [['UNICA', 'Única'], ['SEMANAL', 'Semanal'], ['QUINZENAL', 'Quinzenal (a cada 14 dias)']].map(function (o) { return el('option', { value: o[0] }, o[1]); })),
    fim: el('input', { type: 'date' }),
    convidar: el('input', { type: 'checkbox' }),
    forcar: el('input', { type: 'checkbox' }),
    justificativa: el('input', { type: 'text', placeholder: 'Justificativa (obrigatória)' })
  };
  if (preset.paciente_id) f.paciente.value = preset.paciente_id;
  var campoFim = el('div', { class: 'campo', hidden: true }, [el('label', {}, 'Data final da série (máx. 12 meses)'), f.fim]);
  var caixa = el('div', { class: 'erros', hidden: true });
  var resultado = el('div');
  var nomesTerapeutas = {};
  opc.funcionarios.forEach(function (x) { nomesTerapeutas[x.id] = x.nome; });

  // Serviços: os da ficha do paciente primeiro.
  function montarServicos() {
    var doPac = opc.pacienteServicos.filter(function (x) { return x.paciente_id === f.paciente.value; }).map(function (x) { return x.servico_id; });
    var atual = f.servico.value || preset.servico_id || '';
    limpar(f.servico).appendChild(el('option', { value: '' }, '— serviço —'));
    var g1 = el('optgroup', { label: 'Serviços da ficha do paciente' });
    var g2 = el('optgroup', { label: doPac.length ? 'Outros serviços (será adicionado à ficha)' : 'Serviços' });
    opc.servicos.forEach(function (s) { (doPac.indexOf(s.id) >= 0 ? g1 : g2).appendChild(el('option', { value: s.id, selected: s.id === atual }, s.nome)); });
    if (g1.children.length) f.servico.appendChild(g1);
    f.servico.appendChild(g2);
    montarTerapeutas([]);
  }

  // Terapeuta: SOMENTE quem atua no serviço escolhido (§7.11).
  function montarTerapeutas(marcacoes) {
    var atual = f.terapeuta.value;
    var ids = opc.funcionarioServicos.filter(function (x) { return x.servico_id === f.servico.value; }).map(function (x) { return x.funcionario_id; });
    var porId = {};
    (marcacoes || []).forEach(function (m) { porId[m.id] = m; });
    limpar(f.terapeuta).appendChild(el('option', { value: '' }, f.servico.value ? (ids.length ? '— terapeuta —' : 'Ninguém atua neste serviço') : 'Escolha o serviço primeiro'));
    opc.funcionarios.filter(function (x) { return ids.indexOf(x.id) >= 0; }).forEach(function (x) {
      var m = porId[x.id];
      f.terapeuta.appendChild(el('option', { value: x.id, selected: x.id === atual, title: m && !m.livre ? m.motivo : '' },
        x.nome + (m ? (m.livre ? '  ✓ livre' : '  ✗ ocupado') : '')));
    });
    var serv = opc.servicos.filter(function (s) { return s.id === f.servico.value; })[0];
    if (serv && serv.duracao_min && !f.duracao.value) f.duracao.value = serv.duracao_min;
  }

  function pedido() {
    return {
      paciente_id: f.paciente.value, servico_id: f.servico.value, funcionario_id: f.terapeuta.value, espaco_id: f.espaco.value,
      data_inicio: f.data.value, hora_inicio: f.hora.value, duracao_min: f.duracao.value || '', frequencia: f.freq.value,
      data_fim: f.freq.value === 'UNICA' ? '' : f.fim.value, convidarResponsaveis: f.convidar.checked,
      forcarDisponibilidade: f.forcar.checked, justificativa: f.justificativa.value
    };
  }

  // Marca livre/ocupado quando serviço + data + hora estão preenchidos.
  var marcarTimer;
  function marcarLivres() {
    clearTimeout(marcarTimer);
    if (!f.servico.value || !f.data.value || !f.hora.value) return;
    marcarTimer = setTimeout(function () {
      api('apiAgendaVerificar', { servico_id: f.servico.value, data_inicio: f.data.value, hora_inicio: f.hora.value, duracao_min: f.duracao.value })
        .then(function (r) { montarTerapeutas(r.terapeutas); }).catch(function () {});
    }, 400);
  }

  function verificar() {
    caixa.hidden = true;
    limpar(resultado).appendChild(el('div', { class: 'carregando' }, 'Verificando conflitos…'));
    return api('apiAgendaVerificar', pedido()).then(function (r) {
      limpar(resultado);
      if (!r.itens.length) return r;
      var comConf = r.itens.filter(function (i) { return i.conflitos.length; });
      resultado.appendChild(el('p', { class: comConf.length ? 'alerta-txt' : 'ok-txt' },
        r.itens.length + ' data(s); ' + (comConf.length ? comConf.length + ' com conflito.' : 'todas livres ✓')));
      if (comConf.length) {
        resultado.appendChild(el('ul', { class: 'lista-conflitos' }, comConf.map(function (i) {
          return el('li', {}, [el('b', {}, dataBr(i.data) + ': '), i.conflitos.join(' ')]);
        })));
      }
      if (r.sugestoes && r.sugestoes.length) {
        resultado.appendChild(el('div', { class: 'barra' }, ['Próximos horários livres: '].concat(r.sugestoes.map(function (s) {
          return el('button', { class: 'btn', onclick: function () { f.data.value = s.inicio.slice(0, 10); f.hora.value = hora(s.inicio); verificar(); } },
            DIAS_SEMANA[diaSemanaIso(s.inicio.slice(0, 10))].slice(0, 3) + ' ' + dataBr(s.inicio) + ' ' + hora(s.inicio));
        }))));
      }
      if (r.servicoNaFicha === false) resultado.appendChild(el('p', { class: 'info' }, 'Este serviço ainda não está na ficha do paciente: ao agendar, ele será adicionado.'));
      return r;
    }).catch(function (e) { limpar(resultado); caixa.textContent = e.message; caixa.hidden = false; });
  }

  function agendar(extra) {
    caixa.hidden = true;
    botaoAgendar.disabled = true;
    api('apiAgendar', Object.assign(pedido(), extra || {})).then(function (r) {
      fecharModal();
      var msg = r.criados + ' atendimento(s) agendado(s).' + (r.pulados.length ? ' Datas puladas: ' + r.pulados.map(dataBr).join(', ') + '.' : '');
      avisar(r.sync === 'OK' ? msg : msg + ' ' + r.mensagemSync, r.sync !== 'OK');
      if (aoAgendar) aoAgendar();
    }).catch(function (e) {
      botaoAgendar.disabled = false;
      if (e.codigo === 'SERVICO_FORA_DA_FICHA') {
        if (confirm(e.message)) agendar(Object.assign({}, extra, { confirmarServicoNovo: true }));
        return;
      }
      caixa.textContent = e.message;
      caixa.hidden = false;
      if (e.codigo === 'CONFLITO' && f.freq.value !== 'UNICA') {
        caixa.appendChild(el('div', { style: 'margin-top:8px' }, el('button', { class: 'btn', onclick: function () {
          agendar(Object.assign({}, extra, { pularConflitos: true }));
        } }, 'Agendar pulando as datas em conflito')));
      }
    });
  }

  f.paciente.addEventListener('change', montarServicos);
  f.servico.addEventListener('change', function () { f.duracao.value = ''; montarTerapeutas([]); marcarLivres(); });
  [f.data, f.hora, f.duracao].forEach(function (i) { i.addEventListener('change', marcarLivres); });
  f.freq.addEventListener('change', function () {
    campoFim.hidden = f.freq.value === 'UNICA';
    if (!f.fim.value && f.data.value) f.fim.value = somarDiasIso(f.data.value, 90);
  });

  var botaoAgendar = el('button', { class: 'btn primario', onclick: function () { agendar(); } }, 'Agendar');
  function campo(rotulo, entrada, largo) { return el('div', { class: 'campo' + (largo ? ' largo' : '') }, [el('label', {}, rotulo), entrada]); }
  var forcarBloco = SESSAO.usuario.perfil === 'ADMIN' ? el('div', { class: 'campo largo' }, [
    el('label', {}, [f.forcar, ' Forçar fora da disponibilidade do terapeuta (só Administrador(a); fica na auditoria)']), f.justificativa
  ]) : null;

  abrirModal([
    el('h2', {}, 'Novo agendamento'),
    caixa,
    el('div', { class: 'grade-campos' }, [
      campo('1. Paciente', f.paciente, true), campo('2. Serviço', f.servico, true),
      campo('3. Terapeuta (só quem atua no serviço)', f.terapeuta, true), campo('4. Espaço', f.espaco, true),
      campo('Data', f.data), campo('Hora de início', f.hora), campo('Duração (min)', f.duracao), campo('Frequência', f.freq),
      campoFim,
      el('div', { class: 'campo largo' }, el('label', {}, [f.convidar, ' Convidar os responsáveis (que recebem lembretes) no Google Agenda'])),
      forcarBloco
    ]),
    resultado,
    el('div', { class: 'rodape-form' }, [
      el('button', { class: 'btn', onclick: fecharModal }, 'Cancelar'),
      el('button', { class: 'btn', onclick: verificar }, 'Verificar conflitos'),
      botaoAgendar
    ])
  ]);
  montarServicos();
}

// ---------------------------------------------------------------------------
// Tela Agenda
// ---------------------------------------------------------------------------

var estadoAgenda = { data: null, modo: null, agrupar: 'funcionario', filtroF: '', filtroE: '' };

TELAS.agenda = function (c) {
  if (!estadoAgenda.data) estadoAgenda.data = hojeIso();
  if (!estadoAgenda.modo) estadoAgenda.modo = telaEstreita() ? 'lista' : 'semana';
  limpar(c).appendChild(el('h1', {}, 'Agenda'));
  var opcoes = null;
  var titulo = el('b', { class: 'titulo-periodo' });
  var grade = el('div', { class: 'carregando' }, 'Carregando…');
  var selF = el('select', { onchange: function () { estadoAgenda.filtroF = selF.value; carregar(); } });
  var selE = el('select', { onchange: function () { estadoAgenda.filtroE = selE.value; carregar(); } });
  var selModo = el('select', { onchange: function () { estadoAgenda.modo = selModo.value; carregar(); } },
    [el('option', { value: 'lista' }, 'Lista do dia'), el('option', { value: 'semana' }, 'Semana'), el('option', { value: 'dia' }, 'Dia por terapeuta/espaço')]);
  var selAgr = el('select', { onchange: function () { estadoAgenda.agrupar = selAgr.value; carregar(); } },
    [el('option', { value: 'funcionario' }, 'por terapeuta'), el('option', { value: 'espaco' }, 'por espaço')]);
  selModo.value = estadoAgenda.modo;
  selAgr.value = estadoAgenda.agrupar;

  function passo() { return estadoAgenda.modo === 'semana' ? 7 : 1; }
  c.appendChild(el('div', { class: 'barra barra-agenda' }, [
    el('button', { class: 'btn', onclick: function () { estadoAgenda.data = somarDiasIso(estadoAgenda.data, -passo()); carregar(); } }, '◀'),
    el('button', { class: 'btn', onclick: function () { estadoAgenda.data = hojeIso(); carregar(); } }, 'Hoje'),
    el('button', { class: 'btn', onclick: function () { estadoAgenda.data = somarDiasIso(estadoAgenda.data, passo()); carregar(); } }, '▶'),
    titulo, selModo, selAgr, selF, selE, el('span', { class: 'espaco' }),
    el('button', { class: 'btn primario', onclick: function () {
      novoAgendamento(opcoes, { data: estadoAgenda.modo !== 'semana' ? estadoAgenda.data : hojeIso() }, function () { recarregarOpcoes(); carregar(); });
    } }, '+ Novo agendamento')
  ]));
  var dias = el('div', { class: 'dias-semana', role: 'tablist', 'aria-label': 'Dia' });
  c.appendChild(dias);
  c.appendChild(grade);

  function recarregarOpcoes() {
    return api('apiAgendaOpcoes').then(function (o) {
      opcoes = o;
      limpar(selF).appendChild(el('option', { value: '' }, 'Todos os terapeutas'));
      o.funcionarios.forEach(function (x) { selF.appendChild(el('option', { value: x.id, selected: x.id === estadoAgenda.filtroF }, x.nome)); });
      limpar(selE).appendChild(el('option', { value: '' }, 'Todos os espaços'));
      o.espacos.forEach(function (x) { selE.appendChild(el('option', { value: x.id, selected: x.id === estadoAgenda.filtroE }, x.nome)); });
    });
  }

  function carregar() {
    selAgr.hidden = estadoAgenda.modo !== 'dia';
    dias.hidden = estadoAgenda.modo !== 'lista';
    if (estadoAgenda.modo === 'lista') return carregarLista();
    var ini = estadoAgenda.modo === 'semana' ? segundaDe(estadoAgenda.data) : estadoAgenda.data;
    var fim = estadoAgenda.modo === 'semana' ? somarDiasIso(ini, 6) : ini;
    titulo.textContent = estadoAgenda.modo === 'semana'
      ? dataBr(ini) + ' a ' + dataBr(fim) + '/' + fim.slice(0, 4)
      : DIAS_SEMANA[diaSemanaIso(ini)] + ', ' + dataBr(ini) + '/' + ini.slice(0, 4);
    limpar(grade).className = 'carregando';
    grade.textContent = 'Carregando…';
    api('apiAgendaPeriodo', { inicio: ini, fim: fim, funcionario_id: estadoAgenda.filtroF, espaco_id: estadoAgenda.filtroE }).then(function (lista) {
      limpar(grade).className = 'grade-agenda';
      lista.sort(function (a, b) { return a.inicio < b.inicio ? -1 : 1; });
      var colunas = [];
      if (estadoAgenda.modo === 'semana') {
        for (var i = 0; i < 7; i++) {
          var d = somarDiasIso(ini, i);
          var itens = lista.filter(function (a) { return a.inicio.slice(0, 10) === d; });
          if (i < 5 || itens.length) colunas.push({ titulo: DIAS_SEMANA[diaSemanaIso(d)].slice(0, 3) + ' ' + dataBr(d), itens: itens, hoje: d === hojeIso() });
        }
      } else {
        var chave = estadoAgenda.agrupar === 'espaco' ? 'espaco' : 'terapeuta';
        var grupos = {};
        lista.forEach(function (a) { (grupos[a[chave]] = grupos[a[chave]] || []).push(a); });
        Object.keys(grupos).sort().forEach(function (g) { colunas.push({ titulo: g, itens: grupos[g] }); });
        if (!colunas.length) colunas.push({ titulo: 'Sem atendimentos', itens: [] });
      }
      colunas.forEach(function (col) {
        grade.appendChild(el('div', { class: 'coluna-agenda' + (col.hoje ? ' hoje' : '') }, [
          el('div', { class: 'cab-coluna' }, col.titulo + (col.itens.length ? ' (' + col.itens.length + ')' : '')),
          el('div', {}, col.itens.length ? col.itens.map(function (a) {
            return cartaoAtendimento(a, function (x) { abrirAcoesAtendimento(x, carregar); });
          }) : el('div', { class: 'info vazio-col' }, '—'))
        ]));
      });
    }).catch(function (e) { erroNaTela(grade, e); });
  }

  /**
   * Lista do dia: busca a SEMANA inteira (mesma consulta do modo Semana, já
   * pré-carregada) e mostra só o dia escolhido. Trocar de dia não vai ao servidor.
   */
  function carregarLista() {
    var dia = estadoAgenda.data;
    var ini = segundaDe(dia);
    titulo.textContent = DIAS_SEMANA[diaSemanaIso(dia)] + ', ' + dataBr(dia) + '/' + dia.slice(0, 4);
    limpar(grade).className = 'carregando';
    grade.textContent = 'Carregando…';
    api('apiAgendaPeriodo', { inicio: ini, fim: somarDiasIso(ini, 6), funcionario_id: estadoAgenda.filtroF, espaco_id: estadoAgenda.filtroE }).then(function (lista) {
      limpar(dias);
      for (var i = 0; i < 7; i++) {
        (function (d) {
          var qtd = lista.filter(function (a) { return a.inicio.slice(0, 10) === d && a.status !== 'CANCELADO' && a.status !== 'REMARCADO'; }).length;
          if (i === 6 && !qtd && d !== dia) return;   // domingo só aparece se tiver atendimento
          dias.appendChild(el('button', { type: 'button', role: 'tab', 'aria-selected': d === dia ? 'true' : 'false',
            class: 'dia' + (d === dia ? ' ativo' : '') + (d === hojeIso() ? ' hoje' : ''),
            onclick: function () { estadoAgenda.data = d; carregar(); } }, [
            DIAS_SEMANA[diaSemanaIso(d)].slice(0, 3).toLowerCase(), el('b', {}, d.slice(8, 10)), el('small', {}, qtd ? String(qtd) : '·')
          ]));
        })(somarDiasIso(ini, i));
      }
      var doDia = lista.filter(function (a) { return a.inicio.slice(0, 10) === dia; })
        .sort(function (a, b) { return a.inicio < b.inicio ? -1 : 1; });
      limpar(grade).className = 'cartao lista-dia';
      if (!doDia.length) { grade.appendChild(el('div', { class: 'info vazio-col' }, 'Nenhum atendimento neste dia.')); return; }
      doDia.forEach(function (a) { grade.appendChild(linhaAtendimento(a, carregar)); });
    }).catch(function (e) { erroNaTela(grade, e); });
  }

  recarregarOpcoes().then(carregar).catch(function (e) { erroNaTela(grade, e); });
};

var CLASSE_STATUS = { AGENDADO: 'p-alerta', PRESENTE: 'p-verde', FALTA: 'p-erro', FALTA_JUSTIFICADA: 'p-alerta', CANCELADO: 'p-erro', REMARCADO: 'p-neutro' };

/** Linha de atendimento da lista do dia: hora, cor do serviço, paciente, status e Presente/Falta num toque. */
function linhaAtendimento(a, aoMudar) {
  var riscado = a.status === 'CANCELADO' || a.status === 'REMARCADO';
  var acoes = null;
  if (a.status === 'AGENDADO') {
    var marcar = function (st, rotulo) {
      return function (ev) {
        Array.prototype.forEach.call(ev.target.parentNode.querySelectorAll('button'), function (b) { b.disabled = true; });
        api('apiAtendimentoStatus', a.id, st, '').then(function () { avisar('Registrado: ' + rotulo + '.'); aoMudar(); })
          .catch(function (e) { avisar(e.message, true); aoMudar(); });
      };
    };
    acoes = el('div', { class: 'acoes-linha' }, [
      el('button', { class: 'btn mini primario', type: 'button', onclick: marcar('PRESENTE', 'Presente') }, 'Presente'),
      el('button', { class: 'btn mini', type: 'button', onclick: marcar('FALTA', 'Falta') }, 'Falta'),
      el('button', { class: 'btn mini', type: 'button', title: 'Mais ações', 'aria-label': 'Mais ações', onclick: function () { abrirAcoesAtendimento(a, aoMudar); } }, '⋯')
    ]);
  }
  return el('div', { class: 'atend' + (riscado ? ' riscado' : '') }, [
    el('div', { class: 'hora-at' }, [hora(a.inicio), el('small', {}, duracaoTexto(minutosEntre(a.inicio, a.fim)))]),
    el('div', { class: 'faixa', style: 'background:' + corValida(a.cor, '#78909c') }),
    el('div', { class: 'corpo-at' }, [
      el('div', { class: 'linha-at' }, [
        el('button', { class: 'nome-at', type: 'button', title: 'Abrir ações do atendimento', onclick: function () { abrirAcoesAtendimento(a, aoMudar); } }, nomeCurto(a.paciente)),
        el('span', { class: 'espaco' }),
        el('span', { class: 'pilula ' + (CLASSE_STATUS[a.status] || 'p-neutro') }, (ROTULO_STATUS[a.status] || a.status) + (a.sync_status === 'ERRO' ? ' ⚠' : ''))
      ]),
      el('div', { class: 'det-at' }, a.servico + ' · ' + String(a.terapeuta || '').split(' ')[0] + ' · ' + a.espaco),
      acoes
    ])
  ]);
}
