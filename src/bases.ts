export type Tabla = 'productos' | 'costos' | 'clientes' | 'ventas' | 'equivalencias_taranto' | 'competencia_taranto'
export type Tipo = 'cod' | 'txt' | 'num' | 'fecha' | 'nz'

/** Estructura de cada solapa del Excel original. */
type ConfigEncabezado = { modo: 'encabezados'; campos: Record<string, [string, Tipo]>; requeridos: string[] }
type ConfigPosicion = { modo: 'posicion'; marca: [number, string]; campos: [number, string, Tipo][] }

export const BASES: Record<Tabla, { titulo: string; solapa: string; descripcion: string; config: ConfigEncabezado | ConfigPosicion }> = {
  productos: {
    titulo: 'Productos', solapa: 'BD Productos', descripcion: 'Maestro de productos: código interno, código público, marca y descripción.',
    config: { modo: 'encabezados', requeridos: ['CODIGONUMERICO', 'CODIGOPUBLICO'], campos: {
      CODIGONUMERICO: ['cod_interno', 'cod'], CODIGOPUBLICO: ['cod_publico', 'cod'], DESCRIPCIONMARCA: ['marca', 'txt'],
      DESCRIPCIONPRODUCTOESPANOL: ['descripcion', 'txt'], DESCRIPCIONGRUPO: ['grupo', 'txt'], ESTADO: ['estado', 'num'],
      ESTADOEXPORTACION: ['estado_expo', 'num'] } },
  },
  costos: {
    titulo: 'Costos', solapa: 'Export', descripcion: 'Costo primo, indirectos, variables y costo total por código público.',
    config: { modo: 'encabezados', requeridos: ['CODIGOPUBLICO', 'COSTO PRIMO TOTAL', 'INDIRECTOS'], campos: {
      CODIGOPUBLICO: ['cod_publico', 'cod'], 'CP SIN RETENES': ['cp_sin_retenes', 'num'], 'COSTO KIT RT': ['costo_kit_rt', 'num'],
      'COSTO PRIMO TOTAL': ['costo_primo', 'num'], INDIRECTOS: ['indirectos', 'num'], VARIABLES: ['variables', 'num'],
      'COSTO TOTAL': ['costo_total', 'num'] } },
  },
  clientes: {
    titulo: 'Clientes', solapa: 'BD Clientes', descripcion: 'Cuentas de exportación: código, nombre, país.',
    config: { modo: 'encabezados', requeridos: ['CODCLIENTE', 'NOMBRECLIENTE', 'PAIS'], campos: {
      CODCLIENTE: ['cod_cliente', 'cod'], NOMBRECLIENTE: ['nombre', 'txt'], TIPO: ['id_fiscal', 'txt'], PAIS: ['pais', 'txt'],
      LOCALIDAD: ['localidad', 'txt'] } },
  },
  ventas: {
    titulo: 'Histórico de compras', solapa: 'BD Historico Compras', descripcion: 'Ventas facturadas. Se agregan solo las ventas nuevas.',
    config: { modo: 'encabezados', requeridos: ['CODINTERNO', 'PRECIOPRODUCTO', 'FECHA', 'CODCLIENTE'], campos: {
      CODINTERNO: ['cod_interno', 'cod'], CODPUBLICO: ['cod_publico', 'cod'], MARCAPRODUCTO: ['marca', 'txt'],
      DESCRIPCIONPRODUCTO: ['descripcion', 'txt'], CANTIDAD: ['cantidad', 'num'], PRECIOPRODUCTO: ['precio', 'num'],
      BONIFICACIONPRODUCTO: ['bonificacion', 'num'], FECHA: ['fecha', 'fecha'], NROCOMPROBANTE: ['nro_comprobante', 'txt'],
      CODCLIENTE: ['cod_cliente', 'cod'], NOMBRECLIENTE: ['nombre_cliente', 'txt'], PAIS: ['pais', 'txt'],
      DETALLECOMPROBANTE: ['tipo_comprobante', 'txt'], ANO: ['anio', 'num'] } },
  },
  competencia_taranto: {
    titulo: 'Lista Taranto', solapa: 'Penta', descripcion: 'Costos y precios de Taranto: general y por país.',
    config: { modo: 'posicion', marca: [1, 'ARTICULO'], campos: [
      [1, 'cod_taranto', 'cod'], [2, 'descripcion', 'txt'], [11, 'costo', 'num'], [12, 'fecha_costo', 'fecha'],
      [18, 'precio_general', 'num'], [19, 'chile', 'num'], [20, 'peru', 'num'], [21, 'paraguay', 'num'],
      [22, 'uruguay', 'num'], [23, 'colombia', 'num'], [24, 'usa', 'num'], [25, 'ca', 'num'], [26, 'venezuela', 'num']] },
  },
  equivalencias_taranto: {
    titulo: 'Equivalencias Taranto', solapa: 'CARGA DATOS',
    descripcion: 'Desde el archivo MASTER. Agrega y actualiza: no borra códigos y respeta las correcciones manuales. Rojo = equivalencia aproximada (+CERCANO).',
    config: { modo: 'posicion', marca: [4, 'CODIGO'], campos: [
      [1, 'linea', 'txt'], [2, 'linea_producto', 'txt'], [4, 'cod_illinois', 'cod'], [6, 'cod_taranto', 'nz'], [7, 'material_05', 'nz']] },
  },
}

