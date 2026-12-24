const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

for (const archivo of ['pagos.js', 'detalle_tarea.js']) {
  for (const recibido of [0, 30, 58, 116]) {
    test(`${archivo}: recibidos ${recibido} de 58, solo ofrece cobro si queda pendiente`, async () => {
      const nodos = {};
      const document = {
        getElementById(id) {
          return nodos[id] ??= { value: '', innerHTML: '', dataset: {},
            classList: { add() {}, remove() {} }, addEventListener() {}, querySelectorAll() { return []; } };
        },
        querySelectorAll() { return []; },
      };
      let aperturas = 0;
      const pago = { id: 3, tarea_id: 8, tarea_titulo: 'IVA ficticio', monto: '58.00',
        total_recibido: String(recibido), estado: 'pendiente', recibos: [], comprobantes: [] };
      const contexto = vm.createContext({ document, window: { usuarioActual: { rol: 'gerente' } }, puede: () => true,
        requerirSesion: async () => null, api: { obtenerPagoDeTarea: async () => pago },
        escaparHtml: String, formatearMonto: String, formatearFecha: String,
        abrirModalMovimiento: async () => { aperturas++; return false; }, pago });
      vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/js', archivo), 'utf8'), contexto);
      if (archivo === 'pagos.js') vm.runInContext('pagosCache=[pago];renderizarTabla()', contexto);
      else await vm.runInContext('cargarPago()', contexto);
      const html = nodos[archivo === 'pagos.js' ? 'tabla-pagos' : 'contenido-pago'].innerHTML;
      assert.equal(/data-recibo=|id="btn-registrar-recibo"/.test(html), recibido < 58);
      await vm.runInContext(archivo === 'pagos.js' ? 'registrarRecibo(3)' : 'registrarRecibo(pago)', contexto);
      assert.equal(aperturas, recibido < 58 ? 1 : 0);
    });
  }
}
