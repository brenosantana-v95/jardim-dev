/* Configuração por endereço. Valores públicos por natureza (a proteção está no servidor).
 *
 *  - localhost / 127.0.0.1 → MODO SIMULADO: a API é o servidor local (npm run pwa), com dados fictícios.
 *    Acrescente ?real=1 ao endereço para usar a API real do dev.
 *  - brenosantana-v95.github.io (jardim-dev) → API real do dev.
 *  - Produção: entra na H3 (organização da clínica), nunca antes.
 */
var CONFIG = (function () {
  'use strict';
  var DEV = {
    ambiente: 'dev',
    execUrl: 'https://script.google.com/macros/s/AKfycbw_GZbTXMiV71_l4YEE8ngQ871NJV47KWZrYNEVMje5F3F-UwKxKtGQEiJevSRevr1sAQ/exec',
    clientId: '1080156751743-uc1h18kskh1bcuq82aqhjmvcfatnsl1j.apps.googleusercontent.com',
    simulado: false
  };
  var h = location.hostname;
  var local = h === 'localhost' || h === '127.0.0.1';
  if (local && !/[?&]real=1\b/.test(location.search)) {
    return {
      ambiente: 'dev',
      execUrl: location.origin + '/mock/exec',
      tokenUrl: location.origin + '/mock/token',
      clientId: DEV.clientId,
      simulado: true
    };
  }
  return DEV;
})();
