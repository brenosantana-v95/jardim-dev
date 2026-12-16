/* Tela orcamentos da PWA. Veio de src/ui/orcamentos.html (app antigo), com os ajustes da H2.
 * Regra: texto do servidor só via textContent/el() (nunca innerHTML). */
/* =========================================================================
 * Orçamentos (§7.7) – só ADMIN. O total mostrado aqui é só prévia: o
 * servidor recalcula tudo ao salvar.
 * ========================================================================= */

var ROTULO_STATUS_ORC = { RASCUNHO: 'Rascunho', ENVIADO: 'Enviado', APROVADO: 'Aprovado', RECUSADO: 'Recusado', EXPIRADO: 'Expirado' };

TELAS.orcamentos = function (c) {
  limpar(c).appendChild(el('h1', {}, 'Orçamentos'));
  c.appendChild(el('div', { class: 'barra' }, [
    el('span', { class: 'info' }, 'Numeração automática ORC-AAAA-NNN. Só rascunhos podem ser editados.'),
    el('span', { class: 'espaco' }),
    el('button', { class: 'btn', title: 'Custos, impostos e lucro usados na Calculadora ABA', onclick: editarParametrosAba }, 'Parâmetros ABA'),
    el('button', { class: 'btn primario', onclick: function () { editorOrcamento(null, carregar); } }, '+ Novo orçamento')
  ]));
  var corpo = el('div');
  c.appendChild(corpo);

  function carregar() {
    limpar(corpo).appendChild(el('div', { class: 'carregando' }, 'Carregando…'));
    api('apiOrcamentosLista').then(function (lista) {
      limpar(corpo);
      if (!lista.length) { corpo.appendChild(el('div', { class: 'vazio' }, 'Nenhum orçamento ainda.')); return; }
      corpo.appendChild(el('table', { class: 'tabela' }, [
        el('thead', {}, el('tr', {}, ['Número', 'Para', 'Total', 'Validade', 'Situação', ''].map(function (h) { return el('th', {}, h); }))),
        el('tbody', {}, lista.map(function (o) {
          var sel = el('select', { title: 'Mudar situação' }, Object.keys(ROTULO_STATUS_ORC).map(function (k) {
            return el('option', { value: k, selected: k === o.status }, ROTULO_STATUS_ORC[k]);
          }));
          sel.addEventListener('change', function () {
            var novo = sel.value;
            if (!confirm('Mudar ' + o.numero + ' para "' + ROTULO_STATUS_ORC[novo] + '"?' + (novo === 'ENVIADO' && !o.tem_pdf ? ' O PDF será gerado agora.' : ''))) { sel.value = o.status; return; }
            sel.disabled = true;
            api('apiOrcamentoStatus', o.id, novo).then(function () { avisar('Situação alterada.'); carregar(); })
              .catch(function (e) { sel.disabled = false; sel.value = o.status; avisar(e.message, true); });
          });
          return el('tr', {}, [
            el('td', { style: 'white-space:nowrap' }, o.numero),
            el('td', {}, [o.cliente, o.paciente ? null : el('small', { class: 'info' }, ' (interessado)')]),
            el('td', { style: 'white-space:nowrap' }, formatarMoeda(o.total)),
            el('td', {}, [formatarDataHora(o.validade), o.vencido ? el('span', { class: 'etiqueta alerta', style: 'margin-left:6px' }, 'vencido') : null]),
            el('td', {}, sel),
            el('td', { class: 'acoes' }, [
              el('button', { class: 'btn', onclick: function () { editorOrcamento(o.id, carregar, o.status !== 'RASCUNHO'); } }, o.status === 'RASCUNHO' ? 'Editar' : 'Ver'), ' ',
              o.tem_pdf ? el('button', { class: 'btn', onclick: function () { abrirArquivo('Orcamentos', o.id); } }, 'Abrir PDF') : null, ' ',
              el('button', { class: 'btn', onclick: function (ev) { gerarPdf(o.id, ev.target, carregar); } }, o.tem_pdf ? 'Gerar de novo' : 'Gerar PDF')
            ])
          ]);
        }))
      ]));
    }).catch(function (e) { erroNaTela(corpo, e); });
  }
  carregar();
};

/** Parâmetros da Calculadora ABA (só ADMIN; guardados fora da aba Config). */
function editarParametrosAba() {
  abrirModal(el('div', { class: 'carregando' }, 'Carregando…'));
  api('apiParametrosAbaObter').then(function (lista) {
    var erro = el('div', { class: 'erros', hidden: true });
    var campos = lista.map(function (p) {
      var inp = el('input', { type: 'number', step: 'any', min: '0', value: p.valor === '' ? '' : p.valor,
        placeholder: p.padrao === '' ? 'obrigatório' : 'padrão: ' + p.padrao });
      inp._chave = p.chave;
      return el('div', { class: 'campo' }, [el('label', {}, p.rotulo), inp]);
    });
    var salvar = el('button', { class: 'btn primario' }, 'Salvar');
    salvar.addEventListener('click', function () {
      var dados = {};
      campos.forEach(function (c) { var inp = c.querySelector('input'); dados[inp._chave] = inp.value; });
      salvar.disabled = true; erro.hidden = true;
      api('apiParametrosAbaSalvar', dados).then(function () { fecharModal(); avisar('Parâmetros ABA salvos.'); })
        .catch(function (e) { salvar.disabled = false; erro.textContent = e.message; erro.hidden = false; });
    });
    abrirModal(el('div', {}, [
      el('h2', {}, 'Parâmetros da Calculadora ABA'),
      el('p', { class: 'info' }, 'Mesma conta da aba PRECIFICAÇÃO da planilha: cada parte do custo mensal (4,33 semanas) recebe impostos e lucro. ' +
        'Só o perfil Administrador(a) vê estes valores. Campo vazio volta ao padrão.'),
      erro,
      el('div', { class: 'grade-campos' }, campos),
      el('div', { class: 'rodape-form' }, [el('button', { class: 'btn', onclick: fecharModal }, 'Cancelar'), salvar])
    ]));
  }).catch(function (e) { fecharModal(); avisar(e.message, true); });
}

function gerarPdf(id, botao, depois) {
  if (botao) { botao.disabled = true; botao.textContent = 'Gerando…'; }
  // A aba nova abre já no clique (senão o navegador bloqueia como pop-up).
  var p = api('apiOrcamentoGerarPdf', id);
  abrirUrlDepois(p.then(function (r) { return r.url; }));
  return p.then(function () {
    avisar('PDF gerado e salvo na pasta Orçamentos.');
    if (depois) depois();
  }).catch(function (e) {
    if (botao) { botao.disabled = false; botao.textContent = 'Gerar PDF'; }
    avisar(e.message, true);
  });
}

/** Formulário de orçamento (novo, edição ou só leitura). */
function editorOrcamento(id, aoMudar, somenteLeitura) {
  abrirModal(el('div', { class: 'carregando' }, 'Carregando…'));
  Promise.all([api('apiOrcamentoOpcoes'), id ? api('apiOrcamentoObter', id) : Promise.resolve(null)]).then(function (r) {
    montar(r[0], r[1] || { orcamento: { validade: r[0].validadePadrao, status: 'RASCUNHO' }, itens: [] });
  }).catch(function (e) { fecharModal(); avisar(e.message, true); });

  function montar(op, dados) {
    var o = dados.orcamento;
    var ro = !!somenteLeitura;
    var servicosPorId = {};
    op.servicos.forEach(function (s) { servicosPorId[s.id] = s; });

    // --- Para quem ---
    var tipoPaciente = el('input', { type: 'radio', name: 'tipo_cli', checked: !!o.paciente_id || !o.interessado_nome, disabled: ro });
    var tipoInteressado = el('input', { type: 'radio', name: 'tipo_cli', checked: !o.paciente_id && !!o.interessado_nome, disabled: ro });
    var paciente = el('select', { disabled: ro }, [el('option', { value: '' }, '— selecione o paciente —')].concat(op.pacientes.map(function (p) {
      return el('option', { value: p.id, selected: p.id === o.paciente_id }, p.nome);
    })));
    var nomeInt = el('input', { type: 'text', value: o.interessado_nome || '', placeholder: 'Nome do interessado', disabled: ro });
    var contato = el('input', { type: 'text', value: o.interessado_contato || '', placeholder: 'Telefone ou e-mail (opcional)', disabled: ro });
    function alternar() {
      paciente.hidden = !tipoPaciente.checked;
      nomeInt.hidden = tipoPaciente.checked;
    }
    tipoPaciente.addEventListener('change', alternar);
    tipoInteressado.addEventListener('change', alternar);

    // --- Itens ---
    var corpoItens = el('tbody');
    var totais = el('div', { class: 'totais-orc' });
    var desconto = el('input', { type: 'number', step: '0.01', min: '0', value: o.desconto || '', disabled: ro });
    var validade = el('input', { type: 'date', value: o.validade || '', min: op.hoje, disabled: ro });
    var obs = el('textarea', { value: o.observacoes || '', disabled: ro });

    function linhaItem(it) {
      it = it || {};
      var servico = el('select', { disabled: ro }, [el('option', { value: '' }, '— serviço —')].concat(op.servicos.map(function (s) {
        return el('option', { value: s.id, selected: s.id === it.servico_id }, s.nome);
      })));
      var descricao = el('input', { type: 'text', value: it.descricao || '', placeholder: 'Descrição', disabled: ro });
      var qtd = el('input', { type: 'number', min: '1', step: '1', value: it.quantidade || 1, style: 'width:70px', disabled: ro });
      var valor = el('input', { type: 'number', min: '0', step: '0.01', value: it.valor_unitario === undefined ? '' : it.valor_unitario, style: 'width:110px', disabled: ro });
      var sub = el('td', { class: 'n' });
      var dica = el('div', { class: 'info', style: 'font-size:11px' });
      servico.addEventListener('change', function () {
        var s = servicosPorId[servico.value];
        if (!s) return;
        // Sugestão calculada no servidor (sugestaoItemOrcamento_): descrição com a forma de
        // cobrança (sai no PDF), valor unitário e o que a quantidade significa. Tudo editável.
        var sug = s.sugestao || {};
        descricao.value = sug.descricao || s.nome;
        if (sug.valor_unitario !== '' && sug.valor_unitario !== undefined) valor.value = sug.valor_unitario;
        qtd.title = 'Quantidade: ' + (sug.quantidade || 'quantidade');
        dica.textContent = sug.quantidade && sug.quantidade !== 'quantidade' ? 'Qtd. = ' + sug.quantidade : '';
        recalcular();
      });
      var tr = el('tr', {}, [
        el('td', {}, servico), el('td', {}, descricao), el('td', {}, [qtd, dica]), el('td', {}, valor), sub,
        el('td', {}, ro ? '' : el('button', { class: 'btn perigo', title: 'Remover item', onclick: function () { tr.remove(); recalcular(); } }, '×'))
      ]);
      tr._ler = function () { return { servico_id: servico.value, descricao: descricao.value, quantidade: qtd.value, valor_unitario: valor.value }; };
      tr._sub = sub;
      corpoItens.appendChild(tr);
    }

    function itens() { return Array.prototype.map.call(corpoItens.children, function (tr) { return tr._ler(); }); }

    function recalcular() {
      var subtotal = 0;
      Array.prototype.forEach.call(corpoItens.children, function (tr) {
        var it = tr._ler();
        var s = Math.round((Number(it.quantidade) || 0) * (Number(it.valor_unitario) || 0) * 100) / 100;
        tr._sub.textContent = formatarMoeda(s);
        subtotal += s;
      });
      var d = Number(desconto.value) || 0;
      limpar(totais).appendChild(el('div', {}, 'Subtotal: ' + formatarMoeda(subtotal)));
      if (d) totais.appendChild(el('div', {}, 'Desconto: − ' + formatarMoeda(d)));
      totais.appendChild(el('div', { class: 'total-orc' }, 'Total: ' + formatarMoeda(Math.max(0, subtotal - d))));
    }

    corpoItens.addEventListener('input', recalcular);
    desconto.addEventListener('input', recalcular);
    (dados.itens.length ? dados.itens : (ro ? [] : [{}])).forEach(linhaItem);

    // --- Calculadora ABA: horas/semana (+ transporte) → os 4 itens da planilha ---
    var abaHoras = el('input', { type: 'number', min: '0.5', step: '0.5', style: 'width:90px', placeholder: 'ex.: 10' });
    var abaTransp = el('input', { type: 'number', min: '0', step: '1', style: 'width:90px', placeholder: '0' });
    // Sugere o serviço de terapia ABA (não o de supervisão), se existir.
    var comAba = op.servicos.filter(function (s) { return /\bABA\b/i.test(s.nome); });
    var servicoAba = (comAba.filter(function (s) { return /^terapia/i.test(s.nome); })[0] || comAba[0] || {}).id || '';
    var abaServico = el('select', {}, [el('option', { value: '' }, '— serviço (opcional) —')].concat(op.servicos.map(function (s) {
      return el('option', { value: s.id, selected: s.id === servicoAba }, s.nome);
    })));
    var abaMsg = el('div', { class: 'info' });
    var abaGerar = el('button', { class: 'btn primario' }, 'Adicionar itens');
    var painelAba = el('div', { class: 'cartao', hidden: true, style: 'margin-top:8px' }, [
      el('b', {}, 'Calculadora ABA'),
      el('div', { class: 'barra', style: 'flex-wrap:wrap;gap:8px;margin-top:6px' }, [
        el('label', {}, ['Horas por semana ', abaHoras]),
        el('label', {}, ['Transporte (deslocamentos/semana) ', abaTransp]),
        abaServico, abaGerar
      ]),
      abaMsg
    ]);
    abaGerar.addEventListener('click', function () {
      abaGerar.disabled = true; abaMsg.textContent = 'Calculando…';
      api('apiOrcamentoCalcularAba', { horas_semana: abaHoras.value, transporte_semana: abaTransp.value }).then(function (r) {
        abaGerar.disabled = false;
        // Remove linhas em branco antes de acrescentar os itens calculados.
        Array.prototype.slice.call(corpoItens.children).forEach(function (tr) {
          var it = tr._ler();
          if (!it.servico_id && !String(it.descricao).trim() && String(it.valor_unitario).trim() === '') tr.remove();
        });
        r.itens.forEach(function (it) { linhaItem({ servico_id: abaServico.value, descricao: it.descricao, quantidade: 1, valor_unitario: it.valor_unitario }); });
        recalcular();
        abaMsg.textContent = r.itens.length + ' itens adicionados: ' + formatarMoeda(r.total) + '/mês (lucro de ' + r.lucro_pct + '%). Confira e edite se precisar.';
      }).catch(function (e) { abaGerar.disabled = false; abaMsg.textContent = e.message; });
    });

    var erro = el('div', { class: 'erros', hidden: true });
    var salvar = el('button', { class: 'btn primario', hidden: ro }, 'Salvar rascunho');
    var salvarPdf = el('button', { class: 'btn primario', hidden: ro }, 'Salvar e gerar PDF');

    function enviar(gerar) {
      erro.hidden = true;
      salvar.disabled = salvarPdf.disabled = true;
      var payload = {
        orcamento: {
          id: o.id, paciente_id: tipoPaciente.checked ? paciente.value : '',
          interessado_nome: tipoPaciente.checked ? '' : nomeInt.value, interessado_contato: contato.value,
          validade: validade.value, desconto: desconto.value, observacoes: obs.value
        },
        itens: itens()
      };
      api('apiOrcamentoSalvar', payload).then(function (r) {
        fecharModal();
        avisar('Orçamento ' + r.numero + ' salvo.');
        if (gerar) return gerarPdf(r.id, null, aoMudar);
        aoMudar();
      }).catch(function (e) {
        salvar.disabled = salvarPdf.disabled = false;
        erro.textContent = e.message; erro.hidden = false;
        erro.scrollIntoView({ block: 'nearest' });
      });
    }
    salvar.addEventListener('click', function () { enviar(false); });
    salvarPdf.addEventListener('click', function () { enviar(true); });

    var janela = el('div', { class: 'editor-orc' }, [
      el('h2', {}, o.numero ? 'Orçamento ' + o.numero + (ro ? ' – ' + ROTULO_STATUS_ORC[o.status] : '') : 'Novo orçamento'),
      ro ? el('p', { class: 'info' }, 'Somente leitura. Para editar, mude a situação para Rascunho.') : null,
      erro,
      el('h3', { class: 'titulo-grupo' }, 'Para quem'),
      el('div', { class: 'barra' }, [
        el('label', {}, [tipoPaciente, ' Paciente']), el('label', {}, [tipoInteressado, ' Interessado (ainda não é paciente)'])
      ]),
      el('div', { class: 'grade-campos' }, [el('div', { class: 'campo' }, [paciente, nomeInt]), el('div', { class: 'campo' }, contato)]),
      el('h3', { class: 'titulo-grupo' }, 'Itens'),
      el('table', { class: 'tabela itens-orc' }, [
        el('thead', {}, el('tr', {}, ['Serviço', 'Descrição', 'Qtd.', 'Valor unit. (R$)', 'Subtotal', ''].map(function (h) { return el('th', {}, h); }))),
        corpoItens
      ]),
      ro ? null : el('div', { class: 'barra', style: 'margin-top:6px' }, [
        el('button', { class: 'btn', onclick: function () { linhaItem({}); } }, '+ Item'),
        el('button', { class: 'btn', onclick: function () { painelAba.hidden = !painelAba.hidden; if (!painelAba.hidden) abaHoras.focus(); } }, '🧮 Calculadora ABA')
      ]),
      ro ? null : painelAba,
      el('div', { class: 'grade-campos', style: 'margin-top:12px' }, [
        el('div', { class: 'campo' }, [el('label', {}, 'Desconto (R$)'), desconto]),
        el('div', { class: 'campo' }, [el('label', {}, 'Válido até'), validade]),
        el('div', { class: 'campo largo' }, [el('label', {}, 'Observações (saem no PDF)'), obs])
      ]),
      totais,
      el('div', { class: 'rodape-form' }, [el('button', { class: 'btn', onclick: fecharModal }, ro ? 'Fechar' : 'Cancelar'), salvar, salvarPdf])
    ]);
    abrirModal(janela);
    alternar();
    recalcular();
  }
}
