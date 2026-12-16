/* Tela custohora da PWA. Veio de src/ui/custohora.html (app antigo), com os ajustes da H2.
 * Regra: texto do servidor só via textContent/el() (nunca innerHTML). */
/* =========================================================================
 * Custo da hora de produção – só ADMIN. Os totais vêm do servidor
 * (custoHoraCalc.js) ao salvar.
 * ========================================================================= */

var ROTULO_VINCULO_CUSTO = { FUNCIONARIO: 'CLT', ESTAGIARIO: 'Estagiário', PRESTADOR_SERVICO: 'Prestador' };

TELAS.custohora = function (c) {
  limpar(c).appendChild(el('h1', {}, 'Custo da hora de produção'));
  c.appendChild(el('p', { class: 'info' }, 'Custos fixos + investimentos + quadro funcional, divididos pelas horas de produção do mês (horas por semana × 4). Só o perfil Administrador(a) vê esta tela.'));
  var corpo = el('div', { class: 'carregando' }, 'Carregando…');
  c.appendChild(corpo);
  api('apiCustoHoraObter').then(montar).catch(function (e) { erroNaTela(corpo, e); });

  function numero(v, largura) {
    return el('input', { type: 'number', min: '0', step: '0.01', value: v ? v : '', placeholder: '0', style: 'width:' + (largura || 120) + 'px' });
  }
  function hMes(v) { return String(Math.round(Number(v || 0) * 100) / 100).replace('.', ',') + ' h'; }

  /** Tabela de linhas { nome, valor } com botão de adicionar e remover. */
  function tabelaSimples(titulo, lista) {
    var tbody = el('tbody');
    function linha(x) {
      x = x || {};
      var nome = el('input', { type: 'text', value: x.nome || '', maxlength: '80', placeholder: 'Descrição' });
      var valor = numero(x.valor);
      var tr = el('tr', {}, [el('td', {}, nome), el('td', {}, valor),
        el('td', {}, el('button', { class: 'btn perigo', title: 'Remover', onclick: function () { tr.remove(); } }, '×'))]);
      tr._ler = function () { return { nome: nome.value, valor: valor.value }; };
      tbody.appendChild(tr);
    }
    lista.forEach(linha);
    return {
      ler: function () { return Array.prototype.map.call(tbody.children, function (tr) { return tr._ler(); }); },
      no: el('div', { class: 'cartao' }, [
        el('h2', {}, titulo),
        el('table', { class: 'tabela' }, [el('thead', {}, el('tr', {}, ['Descrição', 'Valor mensal (R$)', ''].map(function (h) { return el('th', {}, h); }))), tbody]),
        el('button', { class: 'btn', style: 'margin-top:6px', onclick: function () { linha({}); } }, '+ Linha')
      ])
    };
  }

  function tabelaInvestimentos(lista) {
    var tbody = el('tbody');
    function linha(x) {
      x = x || {};
      var nome = el('input', { type: 'text', value: x.nome || '', maxlength: '80', placeholder: 'Descrição' });
      var total = numero(x.total);
      var meses = el('input', { type: 'number', min: '1', step: '1', value: x.meses || 12, style: 'width:80px' });
      var tr = el('tr', {}, [el('td', {}, nome), el('td', {}, total), el('td', {}, meses),
        el('td', {}, el('button', { class: 'btn perigo', title: 'Remover', onclick: function () { tr.remove(); } }, '×'))]);
      tr._ler = function () { return { nome: nome.value, total: total.value, meses: meses.value }; };
      tbody.appendChild(tr);
    }
    lista.forEach(linha);
    return {
      ler: function () { return Array.prototype.map.call(tbody.children, function (tr) { return tr._ler(); }); },
      no: el('div', { class: 'cartao' }, [
        el('h2', {}, 'Investimentos (diluídos em meses)'),
        el('table', { class: 'tabela' }, [el('thead', {}, el('tr', {}, ['Descrição', 'Valor total (R$)', 'Meses', ''].map(function (h) { return el('th', {}, h); }))), tbody]),
        el('button', { class: 'btn', style: 'margin-top:6px', onclick: function () { linha({}); } }, '+ Linha')
      ])
    };
  }

  function montar(t) {
    limpar(corpo).className = '';
    var r = t.resultado;
    var erro = el('div', { class: 'erros', hidden: true });

    // --- Resumo ---
    var aplicar = el('button', { class: 'btn primario', disabled: r.custo_hora === null }, 'Usar na Calculadora ABA');
    var mesmo = r.custo_hora !== null && t.custo_hora_aba !== '' && Math.abs(Number(t.custo_hora_aba) - r.custo_hora) < 0.005;
    aplicar.addEventListener('click', function () {
      aplicar.disabled = true;
      api('apiCustoHoraAplicar').then(function (n) { avisar('Custo da hora aplicado à Calculadora ABA.'); montar(n); })
        .catch(function (e) { aplicar.disabled = false; avisar(e.message, true); });
    });
    corpo.appendChild(el('div', { class: 'cartao' }, [
      el('div', { class: 'barra' }, [
        el('div', {}, [el('div', { class: 'info' }, 'Custo da hora'),
          el('div', { class: 'total-orc', style: 'font-size:24px' }, r.custo_hora === null ? 'Faltam as horas de produção' : formatarMoeda(r.custo_hora))]),
        el('span', { class: 'espaco' }), aplicar
      ]),
      el('div', { class: 'info', style: 'margin-top:6px' }, 'Fixos ' + formatarMoeda(r.total_fixos) + ' + investimentos ' + formatarMoeda(r.total_investimentos) +
        ' + quadro ' + formatarMoeda(r.total_quadro) + ' = ' + formatarMoeda(r.custo_total) + ' ÷ ' + hMes(r.horas_mes) + ' de produção'),
      el('div', { class: 'info' }, 'Na Calculadora ABA: ' + (t.custo_hora_aba === '' ? 'não preenchido' : formatarMoeda(t.custo_hora_aba)) + (mesmo ? ' (igual)' : '')),
      el('div', { class: 'info' }, 'Custos variáveis de ' + formatarMoeda(r.total_variaveis) + ' não entram na hora, como na planilha.')
    ]));

    // --- Quadro funcional (funcionários ativos do cadastro) ---
    var leitores = [];
    var corpoQuadro = el('tbody', {}, r.quadro.map(function (q) {
      var sal = numero(q.salario, 100), aj = numero(q.ajuda, 100);
      var h = el('input', { type: 'number', min: '0', max: '80', step: '0.5', value: q.horas_semana || '', placeholder: '0', style: 'width:70px' });
      leitores.push(function (destino) { destino[q.funcionario_id] = { salario: sal.value, ajuda: aj.value, horas_semana: h.value }; });
      return el('tr', {}, [
        el('td', {}, q.nome), el('td', {}, ROTULO_VINCULO_CUSTO[q.vinculo] || q.vinculo),
        el('td', {}, sal), el('td', {}, aj), el('td', {}, h),
        el('td', { style: 'white-space:nowrap' }, hMes(q.horas_mes)), el('td', { style: 'white-space:nowrap' }, formatarMoeda(q.custo))
      ]);
    }));
    var quadro = el('div', { class: 'cartao' }, [
      el('h2', {}, 'Quadro funcional'),
      r.quadro.length ? el('div', { style: 'overflow-x:auto' }, el('table', { class: 'tabela' }, [
        el('thead', {}, el('tr', {}, ['Nome', 'Vínculo', 'Salário (R$)', 'Ajuda de custo (R$)', 'Horas/semana', 'Horas/mês', 'Custo mensal'].map(function (x) { return el('th', {}, x); }))),
        corpoQuadro
      ])) : el('div', { class: 'vazio' }, 'Nenhum funcionário ativo. Cadastre em Funcionários.'),
      el('p', { class: 'info' }, 'Quem não produz atendimento fica com 0 horas: o custo entra, as horas não. CLT inclui FGTS, 13º, férias, 1/3 e multa do FGTS.')
    ]);

    var fixos = tabelaSimples('Custos fixos', t.dados.fixos);
    var invest = tabelaInvestimentos(t.dados.investimentos);
    var variaveis = tabelaSimples('Custos variáveis (informativo)', t.dados.variaveis);

    var salvar = el('button', { class: 'btn primario' }, 'Salvar e recalcular');
    salvar.addEventListener('click', function () {
      var q = {};
      // Mantém dados de quem está inativo agora, caso volte a ser ativado.
      Object.keys(t.dados.quadro || {}).forEach(function (id) { q[id] = t.dados.quadro[id]; });
      leitores.forEach(function (f) { f(q); });
      salvar.disabled = true; erro.hidden = true;
      api('apiCustoHoraSalvar', { fixos: fixos.ler(), investimentos: invest.ler(), variaveis: variaveis.ler(), quadro: q })
        .then(function (n) { avisar('Custos salvos.'); montar(n); })
        .catch(function (e) { salvar.disabled = false; erro.textContent = e.message; erro.hidden = false; erro.scrollIntoView({ block: 'nearest' }); });
    });

    [quadro, fixos.no, invest.no, variaveis.no, erro, el('div', { class: 'rodape-form' }, salvar)].forEach(function (n) { corpo.appendChild(n); });
  }
};
