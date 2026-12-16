/* Tela frequencia da PWA. Veio de src/ui/frequencia.html (app antigo), com os ajustes da H2.
 * Regra: texto do servidor só via textContent/el() (nunca innerHTML). */
/* =========================================================================
 * Frequência dos terapeutas (§7.6): grade funcionário × mês, envio do
 * arquivo escaneado, abrir (com auditoria) e observação.
 * ========================================================================= */

var MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function rotuloCompetencia(comp) {
  var p = String(comp).split('-');
  return MESES_CURTOS[Number(p[1]) - 1] + '/' + p[0];
}

// Ano escolhido fica guardado: a tela pode se redesenhar sozinha com dado novo.
var estadoFrequencia = { ano: null };

TELAS.frequencia = function (c) {
  if (!estadoFrequencia.ano) estadoFrequencia.ano = hojeIso().slice(0, 4);
  var estado = estadoFrequencia;
  limpar(c).appendChild(el('h1', {}, 'Frequência dos terapeutas'));
  c.appendChild(el('p', { class: 'info' }, 'Envie a folha de frequência escaneada (PDF, JPG ou PNG, até 10 MB) de cada funcionário por mês. Clique em um mês para enviar ou consultar.'));
  var titulo = el('strong', { class: 'titulo-periodo' });
  c.appendChild(el('div', { class: 'barra' }, [
    el('button', { class: 'btn', onclick: function () { estado.ano = String(Number(estado.ano) - 1); carregar(); } }, '◀'),
    titulo,
    el('button', { class: 'btn', onclick: function () { estado.ano = String(Number(estado.ano) + 1); carregar(); } }, '▶'),
    el('span', { class: 'espaco' }),
    el('span', { class: 'etiqueta' }, '✓ enviado'), el('span', { class: 'etiqueta alerta' }, '✗ pendente')
  ]));
  var corpo = el('div');
  c.appendChild(corpo);

  function carregar() {
    titulo.textContent = estado.ano;
    limpar(corpo).appendChild(el('div', { class: 'carregando' }, 'Carregando…'));
    api('apiFrequenciaGrade', estado.ano).then(montar).catch(function (e) { erroNaTela(corpo, e); });
  }

  function montar(d) {
    limpar(corpo);
    if (!d.funcionarios.length) { corpo.appendChild(el('div', { class: 'vazio' }, 'Nenhum funcionário ativo.')); return; }
    var porChave = {};
    d.registros.forEach(function (r) { porChave[r.funcionario_id + '|' + r.competencia] = r; });
    var meses = MESES_CURTOS.map(function (m, i) { return d.ano + '-' + (i < 9 ? '0' : '') + (i + 1); });

    var tabela = el('table', { class: 'tabela grade-freq' }, [
      el('thead', {}, el('tr', {}, [el('th', {}, 'Funcionário')].concat(MESES_CURTOS.map(function (m) { return el('th', {}, m); })))),
      el('tbody', {}, d.funcionarios.map(function (f) {
        return el('tr', {}, [el('td', { class: 'nome-freq' }, [f.nome, f.status && f.status !== 'ATIVO' ? el('small', { class: 'info' }, ' (' + f.status.toLowerCase() + ')') : null])]
          .concat(meses.map(function (comp) {
            var r = porChave[f.id + '|' + comp];
            if (r) {
              return el('td', {}, el('button', {
                class: 'cel-freq ok', title: 'Enviado – ' + r.nome_arquivo + (r.observacao ? '\n' + r.observacao : ''),
                onclick: function () { detalhes(f, comp, r); }
              }, r.observacao ? '✓*' : '✓'));
            }
            if (comp > d.mesAtual) return el('td', { class: 'info' }, '');
            return el('td', {}, el('button', {
              class: 'cel-freq pend', title: 'Pendente – clique para enviar',
              onclick: function () { enviar(f, comp, null); }
            }, '✗'));
          })));
      }))
    ]);
    corpo.appendChild(el('div', { style: 'overflow-x:auto' }, tabela));
    corpo.appendChild(el('p', { class: 'info' }, '✓* = enviado com observação.'));
  }

  function detalhes(f, comp, r) {
    var obs = el('textarea', { value: r.observacao || '', maxLength: 500 });
    abrirModal([
      el('h2', {}, 'Frequência – ' + f.nome + ' – ' + rotuloCompetencia(comp)),
      el('p', {}, ['Arquivo: ', el('strong', {}, r.nome_arquivo)]),
      el('p', { class: 'info' }, 'Enviado em ' + formatarDataHora(r.criado_em) + ' por ' + r.criado_por),
      el('div', { class: 'campo' }, [el('label', {}, 'Observação'), obs]),
      el('div', { class: 'rodape-form' }, [
        el('button', { class: 'btn', onclick: function () { abrirArquivo('Frequencias', r.id); } }, 'Abrir arquivo'),
        el('button', { class: 'btn', onclick: function () { enviar(f, comp, r); } }, 'Substituir arquivo'),
        el('span', { class: 'espaco' }),
        el('button', { class: 'btn', onclick: fecharModal }, 'Fechar'),
        el('button', { class: 'btn primario', onclick: function (ev) {
          ev.target.disabled = true;
          api('apiFrequenciaObservacao', r.id, obs.value).then(function () {
            fecharModal(); avisar('Observação salva.'); carregar();
          }).catch(function (e) { ev.target.disabled = false; avisar(e.message, true); });
        } }, 'Salvar observação')
      ])
    ]);
  }

  function enviar(f, comp, anterior) {
    var arq = el('input', { type: 'file', accept: 'application/pdf,image/jpeg,image/png' });
    var obs = el('textarea', { value: anterior ? anterior.observacao || '' : '', maxLength: 500 });
    var erro = el('div', { class: 'erros', hidden: true });
    var botao = el('button', { class: 'btn primario', onclick: function () {
      erro.hidden = true;
      if (!arq.files[0]) { erro.textContent = 'Escolha o arquivo escaneado.'; erro.hidden = false; return; }
      botao.disabled = true;
      botao.textContent = 'Enviando…';
      lerArquivo(arq.files[0]).then(function (a) {
        return api('apiFrequenciaEnviar', Object.assign(a, { funcionario_id: f.id, competencia: comp, observacao: obs.value }));
      }).then(function () {
        fecharModal(); avisar('Frequência enviada.'); carregar();
      }).catch(function (e) {
        botao.disabled = false; botao.textContent = 'Enviar';
        erro.textContent = e.message; erro.hidden = false;
      });
    } }, 'Enviar');
    abrirModal([
      el('h2', {}, (anterior ? 'Substituir frequência – ' : 'Enviar frequência – ') + f.nome + ' – ' + rotuloCompetencia(comp)),
      anterior ? el('p', { class: 'alerta-txt' }, 'O arquivo atual (' + anterior.nome_arquivo + ') fica guardado no histórico; a grade passa a mostrar o novo.') : null,
      erro,
      el('div', { class: 'campo' }, [el('label', {}, ['Arquivo escaneado (PDF, JPG ou PNG, até 10 MB)', el('span', { class: 'obrig' }, ' *')]), arq]),
      el('div', { class: 'campo' }, [el('label', {}, 'Observação (opcional)'), obs]),
      el('div', { class: 'rodape-form' }, [el('button', { class: 'btn', onclick: fecharModal }, 'Cancelar'), botao])
    ]);
  }

  carregar();
};
