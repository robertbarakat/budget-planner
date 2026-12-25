/** Vero se le due cifre (in euro) sono diverse al centesimo: solo allora ha senso dire cosa direbbe il calcolo. */
export const differs = (a: number, b: number) => Math.round(a * 100) !== Math.round(b * 100)
