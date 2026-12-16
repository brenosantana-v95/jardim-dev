/* =========================================================================
 * Pré-carga: as leituras que as telas fazem ao abrir, buscadas logo depois
 * do login, em lote e em segundo plano. Assim cada menu já abre com dado.
 *
 * É a mesma lista de chamadasIniciais_ do servidor (src/carga.js), com os
 * MESMOS argumentos das telas (o cache procura por "nome + argumentos").
 * O teste test/pwa-precarga.test.js garante que as duas listas batem.
 * A lista depende do perfil: a SECRETARIA não pede nada de ADMIN.
 * ========================================================================= */
(function (raiz) {
  'use strict';

  function somarDias(iso, n) {
    var p = iso.split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] + n)).toISOString().slice(0, 10);
  }
  function segundaDe(iso) {
    var p = iso.split('-').map(Number);
    var ds = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
    return somarDias(iso, ds === 0 ? -6 : 1 - ds);
  }

  /** Cadastros-base e as referências deles (Servicos → Especialidades). */
  var CADASTROS = ['Especialidades', 'Servicos', 'Espacos'];
  var REFS_CADASTROS = ['Especialidades'];

  /** perfil: 'ADMIN' | 'SECRETARIA'; hoje: 'AAAA-MM-DD' (Manaus). Lista de { nome, args }. */
  function chamadasPrecarga(perfil, hoje) {
    var c = [];
    function add(nome) { c.push({ nome: nome, args: Array.prototype.slice.call(arguments, 1) }); }
    add('apiPainelInicio');
    add('apiAgendaOpcoes');
    var seg = segundaDe(hoje);
    [0, -7, 7].forEach(function (d) {
      var ini = somarDias(seg, d);
      add('apiAgendaPeriodo', { inicio: ini, fim: somarDias(ini, 6), funcionario_id: '', espaco_id: '' });
    });
    add('apiPacientesLista');
    add('apiEsquema', 'Pacientes');
    add('apiEsquema', 'Contatos');
    add('apiListar', 'Servicos');
    add('apiListar', 'Especialidades');
    add('apiFuncionariosLista');
    add('apiListar', 'Servicos', { incluirInativos: true });
    add('apiEsquema', 'Funcionarios');
    add('apiFrequenciaGrade', hoje.slice(0, 4));
    CADASTROS.forEach(function (n) {
      add('apiEsquema', n);
      add('apiListar', n, { incluirInativos: false });
    });
    REFS_CADASTROS.forEach(function (r) { add('apiListar', r, { incluirInativos: true }); });
    if (perfil === 'ADMIN') {
      add('apiEsquema', 'FuncionariosFicha');
      add('apiOrcamentosLista');
      add('apiOrcamentoOpcoes');
      add('apiCustoHoraObter');
      add('apiUsuariosListar');
      add('apiListar', 'Config');
      add('apiListar', 'Auditoria');
    }
    return c;
  }

  var exporta = { chamadasPrecarga: chamadasPrecarga, segundaDe: segundaDe, somarDias: somarDias };
  if (typeof module !== 'undefined' && module.exports) module.exports = exporta;
  else raiz.JTPrecarga = exporta;
})(this);
