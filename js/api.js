/* =========================================================================
 * Comunicação com o servidor (Apps Script como API) – ver api/CONTRATO.md.
 *
 * Duas peças, sem dependência do navegador (testadas em Node com fetch falso):
 *
 * 1. criarTransporte(): fetch POST com corpo text/plain (sem cabeçalhos extras,
 *    para não gerar preflight), sessão, login/logout, LOTE AUTOMÁTICO (todas as
 *    chamadas feitas no mesmo instante viajam juntas num só pedido) e tradução
 *    de erros. A sessão nunca vai na URL.
 *
 * 2. criarCache(): cache em memória "mostra e atualiza" (§5A do plano).
 *    Leitura já vista volta na hora com o último dado e é atualizada em
 *    segundo plano; se a resposta nova for diferente, avisa quem escuta
 *    (a tela se redesenha). Gravação limpa o cache. Sair limpa tudo.
 * ========================================================================= */
(function (raiz) {
  'use strict';

  var MAX_LOTE = 20;   // limite do roteador por pedido

  var MSG = {
    SEM_CONEXAO: 'Sem conexão com a internet. Verifique a rede e tente de novo.',
    RESPOSTA_ESTRANHA: 'O servidor respondeu de um jeito inesperado. Tente de novo em instantes.',
    INESPERADO: 'Algo deu errado no servidor. Tente de novo; se repetir, avise o(a) administrador(a).',
    PROGRAMACAO: 'Erro interno do app. Recarregue a página; se repetir, avise o(a) administrador(a).',
    SESSAO: 'Sua sessão terminou. Entre de novo com a sua conta Google.',
    TOKENINFO_FALHOU: 'O servidor não conseguiu confirmar o login com o Google. Tente de novo.',
    CORPO_GRANDE: 'O arquivo é grande demais para enviar. Use um arquivo de até 10 MB.'
  };
  var CODIGOS_PROGRAMACAO = { ROTA_INVALIDA: 1, ARGS_INVALIDOS: 1, LOTE_INVALIDO: 1, CORPO_INVALIDO: 1, ACAO_INVALIDA: 1 };

  /** Erro com código, a partir de uma resposta { ok:false, erro, codigo }. */
  function erroDaResposta(r) {
    var codigo = (r && r.codigo) || 'ERRO';
    var msg = (r && r.erro) || MSG.INESPERADO;
    if (codigo === 'INESPERADO') msg = MSG.INESPERADO;
    else if (CODIGOS_PROGRAMACAO[codigo]) msg = MSG.PROGRAMACAO + ' (' + codigo + ')';
    else if (codigo === 'CORPO_GRANDE') msg = MSG.CORPO_GRANDE;
    else if (codigo === 'TOKENINFO_FALHOU') msg = MSG.TOKENINFO_FALHOU;
    var e = new Error(msg);
    e.codigo = codigo;
    if (r && r.detalheDev) e.detalheDev = r.detalheDev;
    return e;
  }

  function erro(msg, codigo) {
    var e = new Error(msg);
    e.codigo = codigo;
    return e;
  }

  /**
   * opc: {
   *   url: endereço do /exec,
   *   fetch: função fetch,
   *   armazenamento: objeto tipo sessionStorage (getItem/setItem/removeItem),
   *   renovarSessao: () => Promise<boolean>  (login silencioso; true se conseguiu),
   *   aoPerderAcesso: (erro) => void          (NAO_AUTORIZADO ou sessão perdida de vez),
   *   adiar: (fn) => void                     (padrão: setTimeout 0; junta as chamadas do mesmo instante),
   *   aoMedir: ({ fns, ms, msServidor }) => void
   * }
   */
  function criarTransporte(opc) {
    var arm = opc.armazenamento;
    var adiar = opc.adiar || function (fn) { setTimeout(fn, 0); };
    var estado = { sessao: (arm && arm.getItem('jt_sessao')) || '', fila: [], agendado: false, renovando: null };

    /** Um POST ao /exec. Sempre devolve o JSON da resposta (ou rejeita com erro amigável). */
    function enviar(corpo) {
      var texto = JSON.stringify(corpo);
      var t0 = Date.now();
      return Promise.resolve().then(function () {
        // Sem headers: o fetch manda "text/plain;charset=UTF-8" e não há preflight.
        return opc.fetch(opc.url, { method: 'POST', body: texto, redirect: 'follow', credentials: 'omit' });
      }).then(function (res) {
        return res.text().then(function (t) {
          var j;
          try { j = JSON.parse(t); } catch (e) { throw erro(MSG.RESPOSTA_ESTRANHA, 'RESPOSTA_ESTRANHA'); }
          if (!j || typeof j !== 'object') throw erro(MSG.RESPOSTA_ESTRANHA, 'RESPOSTA_ESTRANHA');
          if (opc.aoMedir) {
            opc.aoMedir({ fns: corpo.fn ? [corpo.fn] : corpo.lote ? corpo.lote.map(function (x) { return x.fn; }) : [corpo.acao], ms: Date.now() - t0, msServidor: j.ms });
          }
          return j;
        });
      }, function () {
        throw erro(MSG.SEM_CONEXAO, 'SEM_CONEXAO');
      });
    }

    function guardarSessao(s) {
      estado.sessao = s || '';
      if (!arm) return;
      if (s) arm.setItem('jt_sessao', s); else arm.removeItem('jt_sessao');
    }

    /** Login com o ID token do Google. Devolve os dados do contrato (usuario, menus...). */
    function login(idToken, extra) {
      var corpo = { acao: 'login', idToken: idToken };
      Object.keys(extra || {}).forEach(function (k) { if (extra[k] !== undefined && extra[k] !== '') corpo[k] = extra[k]; });
      return enviar(corpo).then(function (r) {
        if (!r.ok) throw erroDaResposta(r);
        guardarSessao(r.dados.sessao);
        return r.dados;
      });
    }

    /** Sair: apaga a sessão no servidor (sem esperar dar certo) e aqui. */
    function logout() {
      var s = estado.sessao;
      guardarSessao('');
      estado.fila.splice(0).forEach(function (it) { it.falha(erro(MSG.SESSAO, 'SEM_SESSAO')); });
      if (!s) return Promise.resolve();
      return enviar({ acao: 'logout', sessao: s }).then(function () {}, function () {});
    }

    /** Uma única renovação por vez, compartilhada por todas as chamadas que a pediram. */
    function renovar() {
      if (!estado.renovando) {
        estado.renovando = Promise.resolve()
          .then(function () { return opc.renovarSessao ? opc.renovarSessao() : false; })
          .then(function (ok) { return !!ok && !!estado.sessao; }, function () { return false; })
          .then(function (ok) { estado.renovando = null; return ok; });
      }
      return estado.renovando;
    }

    /** Manda um grupo (1 = chamar, 2+ = lote). tentativa: 0 ou 1 (depois de renovar a sessão). */
    function despachar(grupo, tentativa) {
      if (!estado.sessao) return tratarSemSessao(grupo, tentativa, erro(MSG.SESSAO, 'SEM_SESSAO'));
      var corpo = grupo.length === 1
        ? { acao: 'chamar', sessao: estado.sessao, fn: grupo[0].fn, args: grupo[0].args }
        : { acao: 'lote', sessao: estado.sessao, lote: grupo.map(function (it) { return { fn: it.fn, args: it.args }; }) };
      enviar(corpo).then(function (r) {
        if (!r.ok && r.codigo === 'SEM_SESSAO') return tratarSemSessao(grupo, tentativa, erroDaResposta(r));
        if (!r.ok && r.codigo === 'NAO_AUTORIZADO') {
          var e = erroDaResposta(r);
          guardarSessao('');
          if (opc.aoPerderAcesso) opc.aoPerderAcesso(e);
          return grupo.forEach(function (it) { it.falha(e); });
        }
        if (grupo.length === 1) {
          if (r.ok) grupo[0].ok(r.dados); else grupo[0].falha(erroDaResposta(r));
          return;
        }
        if (!r.ok) return grupo.forEach(function (it) { it.falha(erroDaResposta(r)); });
        var lista = Array.isArray(r.dados) ? r.dados : [];
        grupo.forEach(function (it, i) {
          var x = lista[i];
          if (x && x.ok) it.ok(x.dados); else it.falha(erroDaResposta(x || { codigo: 'RESPOSTA_ESTRANHA', erro: MSG.RESPOSTA_ESTRANHA }));
        });
      }, function (e) {
        grupo.forEach(function (it) { it.falha(e); });
      });
    }

    function tratarSemSessao(grupo, tentativa, e) {
      if (tentativa >= 1) {
        if (opc.aoPerderAcesso) opc.aoPerderAcesso(e);
        return grupo.forEach(function (it) { it.falha(e); });
      }
      renovar().then(function (ok) {
        if (ok) return despachar(grupo, tentativa + 1);
        var e2 = erro(MSG.SESSAO, 'SEM_SESSAO');
        if (opc.aoPerderAcesso) opc.aoPerderAcesso(e2);
        grupo.forEach(function (it) { it.falha(e2); });
      });
    }

    function esvaziarFila() {
      estado.agendado = false;
      var fila = estado.fila.splice(0);
      for (var i = 0; i < fila.length; i += MAX_LOTE) despachar(fila.slice(i, i + MAX_LOTE), 0);
    }

    /** Chama uma rota da lista branca. Promise com os dados (ou erro com .codigo). */
    function chamar(fn, args) {
      return new Promise(function (ok, falha) {
        estado.fila.push({ fn: fn, args: args || [], ok: ok, falha: falha });
        if (!estado.agendado) { estado.agendado = true; adiar(esvaziarFila); }
      });
    }

    return {
      login: login,
      logout: logout,
      chamar: chamar,
      ping: function () { return enviar({ acao: 'ping' }); },
      temSessao: function () { return !!estado.sessao; },
      _estado: estado
    };
  }

  // -------------------------------------------------------------------------
  // Cache "mostra e atualiza"
  // -------------------------------------------------------------------------

  /** Leituras que podem sair do cache (as mesmas do app atual). */
  var LEITURAS = {
    apiEsquema: 1, apiListar: 1, apiPacientesLista: 1, apiFuncionariosLista: 1, apiAgendaOpcoes: 1, apiAgendaPeriodo: 1,
    apiPainelInicio: 1, apiFrequenciaGrade: 1, apiOrcamentosLista: 1, apiOrcamentoOpcoes: 1, apiCustoHoraObter: 1,
    apiUsuariosListar: 1, apiParametrosAbaObter: 1, apiPacienteFicha: 1, apiFuncionarioFicha: 1, apiOrcamentoObter: 1,
    apiResumoSemanal: 1, apiSessao: 1,
    apiTelaInicio: 1, apiTelaAgenda: 1, apiTelaPacientes: 1, apiTelaFuncionarios: 1, apiTelaFrequencia: 1, apiTelaCadastros: 1,
    apiTelaOrcamentos: 1, apiTelaCustoHora: 1, apiTelaUsuarios: 1, apiTelaConfig: 1, apiTelaAuditoria: 1
  };
  /** Consultas que sempre vão ao servidor (conferem na hora) e não alteram dados. */
  var CONSULTAS = { apiAgendaVerificar: 1, apiLembretesPrevia: 1, apiOrcamentoCalcularAba: 1, apiArquivoAbrir: 1 };
  /** Erros que garantem que nada foi gravado (não precisa limpar o cache). */
  var NADA_GRAVADO = { VALIDACAO: 1, ACESSO_NEGADO: 1, CONFLITO: 1, SERVICO_FORA_DA_FICHA: 1, SEM_CONEXAO: 1, SEM_SESSAO: 1,
    ROTA_INVALIDA: 1, ARGS_INVALIDOS: 1, CORPO_GRANDE: 1, NAO_AUTORIZADO: 1 };

  /**
   * Chave do cache. As chaves dos objetos vão em ordem alfabética, para que
   * { inicio, fim } e { fim, inicio } sejam a mesma consulta.
   */
  function chaveCache(nome, args) {
    function canonico(v) {
      if (Array.isArray(v)) return v.map(canonico);
      if (v && typeof v === 'object') {
        var o = {};
        Object.keys(v).sort().forEach(function (k) { o[k] = canonico(v[k]); });
        return o;
      }
      return v;
    }
    return nome + JSON.stringify(canonico(args || []));
  }

  /**
   * opc: {
   *   chamar: (fn, args) => Promise   (o transporte),
   *   agora: () => ms                 (padrão Date.now),
   *   frescoMs: número                (abaixo disto não atualiza de novo; padrão 15 s),
   *   aoLer: (chave) => void          (a tela atual leu esta chave),
   *   aoMudar: (chave) => void        (chegou dado novo e diferente para esta chave),
   *   aoGravar: () => void            (uma gravação limpou o cache)
   * }
   */
  function criarCache(opc) {
    var agora = opc.agora || function () { return Date.now(); };
    var frescoMs = opc.frescoMs === undefined ? 15000 : opc.frescoMs;
    var c = { dados: {}, emVoo: {}, geracao: 0 };

    function buscar(nome, args, k) {
      if (c.emVoo[k]) return c.emVoo[k];
      var geracao = c.geracao;
      var p = opc.chamar(nome, args).then(function (d) {
        var txt = JSON.stringify(d);
        if (geracao === c.geracao) {
          var antigo = c.dados[k];
          c.dados[k] = { txt: txt, em: agora() };
          if (antigo && antigo.txt !== txt && opc.aoMudar) opc.aoMudar(k);
        }
        return JSON.parse(txt);
      });
      c.emVoo[k] = p;
      var fim = function () { if (c.emVoo[k] === p) delete c.emVoo[k]; };
      p.then(fim, fim);
      return p;
    }

    /** Chama uma API. Leituras: cache "mostra e atualiza". Gravações: limpam o cache. */
    function api(nome, args) {
      args = args || [];
      if (LEITURAS[nome]) {
        var k = chaveCache(nome, args);
        if (opc.aoLer) opc.aoLer(k);
        var tem = c.dados[k];
        if (tem) {
          if (agora() - tem.em >= frescoMs) buscar(nome, args, k).catch(function () { /* fica o dado antigo */ });
          return Promise.resolve(JSON.parse(tem.txt));   // cópia nova: a tela pode alterar à vontade
        }
        return buscar(nome, args, k);
      }
      if (CONSULTAS[nome]) return opc.chamar(nome, args);
      return opc.chamar(nome, args).then(function (d) {
        invalidar();
        return d;
      }, function (e) {
        if (!e || !NADA_GRAVADO[e.codigo]) invalidar();   // pode ter gravado algo
        throw e;
      });
    }

    /** Busca do servidor sem mostrar o dado antigo (botão Atualizar, pré-carga). */
    function buscarAgora(nome, args) {
      return buscar(nome, args || [], chaveCache(nome, args || []));
    }

    function invalidar() {
      c.geracao++;
      c.dados = {};
      c.emVoo = {};
      if (opc.aoGravar) opc.aoGravar();
    }

    function limpar() {
      c.geracao++;
      c.dados = {};
      c.emVoo = {};
    }

    return {
      api: api,
      buscarAgora: buscarAgora,
      invalidar: invalidar,
      limpar: limpar,
      tem: function (nome, args) { return !!c.dados[chaveCache(nome, args)]; },
      tamanho: function () { return Object.keys(c.dados).length; },
      _c: c
    };
  }

  var exporta = {
    criarTransporte: criarTransporte, criarCache: criarCache, chaveCache: chaveCache,
    erroDaResposta: erroDaResposta, MSG: MSG, LEITURAS: LEITURAS, CONSULTAS: CONSULTAS, MAX_LOTE: MAX_LOTE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = exporta;
  else raiz.JTApi = exporta;
})(this);
