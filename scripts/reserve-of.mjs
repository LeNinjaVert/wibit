/*
 * esbuild peut raccourcir un nom de variable en « of » ; l'analyseur de Vite lit alors « of/2 » comme le début
 * d'une expression régulière et la construction échoue. Citer un « of » global suffit à réserver ce nom.
 */
export const reserveOf = () => ({ name: 'reserve-of', enforce: 'pre', renderChunk: (code) => ({ code: `${code}\n;typeof of;`, map: null }) });
