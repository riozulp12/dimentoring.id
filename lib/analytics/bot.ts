/** Bot umum dari user agent (hanya dibaca, tidak disimpan). */
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|curl|wget|python|httpclient|monitor/i;

export const agenBot = (agen: string | null) => !agen || BOT.test(agen);
