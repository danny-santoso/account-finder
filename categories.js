// The user's own categories, such as Flights. Gmail finds candidates by keyword, then a small yes/no model
// (logistic regression, one per category) decides which belong. It trains here, on this user's answers only.
import {EXAMPLES} from "./examples.js";
import {tidy} from "./detector.js";
import {features, normalise} from "./model.js";

const lines = s => s.trim().split("\n").map(x => x.trim());
const list = s => s.split(",").map(x => x.trim());

// Ready-made starting points. yes/no are hand-written examples.
export const TEMPLATES = [
  {name: "Flights", match: /flight|airline|boarding|penerbangan|pesawat/i,
    words: list("flight, boarding pass, boarding, check-in, itinerary, e-ticket, eticket, penerbangan, pesawat, e-tiket"),
    yes: lines(`Your flight booking is confirmed
      Time to check in for your flight
      Online check-in is now open
      Check in now for your trip to Bali
      You're checked in, here is your boarding pass
      Your boarding pass
      Your e-ticket receipt
      E-ticket itinerary for booking ABC0
      Your travel itinerary Jakarta to Singapore
      Flight schedule change
      Your flight has been delayed
      Your flight has been cancelled
      Gate change for flight GA0
      Flight reminder departing tomorrow
      E-tiket pesawat kamu
      E-tiket penerbangan Jakarta Denpasar
      Saatnya check-in online
      Check-in online sudah dibuka
      Perubahan jadwal penerbangan
      Penerbangan kamu besok`),
    no: lines(`Cheap flights from 0
      Flight deals this week
      Flight sale ends tonight
      0% off flights
      Fare alert prices dropped
      Earn double miles on your next flight
      Where will you fly next
      Promo tiket pesawat mulai 0
      Diskon tiket pesawat
      Tiket pesawat murah
      Your hotel check-in is tomorrow
      Check-in instructions for your stay
      Hotel check-in details
      Weekly team check-in
      Daily check-in reminder
      Check in on your goals
      Onboarding guide
      Your training itinerary`)},
  {name: "Hotels and stays", match: /hotel|stay|accommodation|penginapan/i,
    words: list("hotel, your stay, accommodation, check-in, reservation, penginapan, menginap, villa"),
    yes: lines(`Your hotel booking is confirmed
      Reservation confirmed at the hotel
      Your upcoming stay
      Check-in instructions for your stay
      Your hotel check-in is tomorrow
      Thank you for staying with us
      Voucher hotel kamu
      Pesanan hotel kamu berhasil
      Your accommodation booking`),
    no: lines(`Hotel deals this weekend
      Save 0% on hotels
      Promo hotel murah
      Online check-in for your flight
      Your restaurant reservation
      Weekly check-in
      Find your next stay`)},
  {name: "Orders and deliveries", match: /order|deliver|shopping|package|parcel|pesanan|belanja|paket/i,
    words: list("order, shipped, delivery, delivered, package, parcel, tracking, pesanan, dikirim, paket, resi"),
    yes: lines(`Your order is confirmed
      Your order has shipped
      Your package was delivered
      Out for delivery
      Tracking number for your parcel
      Your order is ready for pickup
      Pesanan kamu sudah dikirim
      Pesanan kamu telah selesai
      Paket kamu sudah sampai
      Nomor resi pesanan kamu`),
    no: lines(`Order now and save 0%
      Free delivery this weekend
      Last chance to order
      In order to improve our service
      Travel package deals
      Gratis ongkir untuk pesanan berikutnya
      Paket liburan murah`)},
  {name: "Bills and receipts", match: /bill|receipt|invoice|payment|tagihan|pembayaran|kuitansi/i,
    words: list("invoice, receipt, bill, payment, statement, tagihan, pembayaran, kuitansi, bukti bayar"),
    yes: lines(`Your receipt from brandname
      Invoice 0 is ready
      Your bill is due
      Payment received
      Payment failed
      Payment confirmation
      Your monthly statement is ready
      Tagihan bulan ini
      Pembayaran berhasil
      Bukti pembayaran kamu`),
    no: lines(`Lower your bill today
      New payment options available
      Update to our payment terms
      Get cashback on your next payment
      Promo pembayaran cashback
      A statement from our CEO`)},
  {name: "Subscriptions", match: /subscri|membership|langganan|trial/i,
    words: list("subscription, renewal, renews, membership, free trial, trial, langganan, perpanjang"),
    yes: lines(`Your subscription is confirmed
      Your subscription will renew soon
      Your subscription has been cancelled
      Your free trial ends soon
      Your membership has been renewed
      We couldn't renew your subscription
      Langganan kamu aktif
      Langganan kamu akan diperpanjang`),
    no: lines(`Subscribe and save 0%
      Confirm your newsletter subscription
      Start your free trial today
      Try premium for free
      Coba gratis langganan premium
      Clinical trial results`)},
  {name: "Tickets and events", match: /ticket|event|concert|acara|konser/i,
    words: list("ticket, tickets, event, concert, registration, tiket, acara, konser"),
    yes: lines(`Your tickets for the concert
      Your event ticket is attached
      You're registered for the event
      Event reminder tomorrow
      Here are your tickets
      Tiket konser kamu
      Tiket acara kamu sudah terbit`),
    no: lines(`Your support ticket has been closed
      Ticket 0 updated
      Tickets on sale now
      Upcoming events near you
      Promo tiket pesawat
      Get 0% off tickets`)},
];
export const templateFor = name => TEMPLATES.find(t => t.match.test(name));

/** Turn typed text into search words. "from:site.com" searches a sender. */
export function parseWords(text) {
  const out = [];
  for (const raw of String(text).split(/[,\n]/)) {
    const w = tidy(raw).toLowerCase().replace(/["(){}\\]/g, "").slice(0, 60);
    if (w.length > 1 && !out.includes(w) && (!w.startsWith("from:") || /^from:[a-z0-9.@_+-]+$/.test(w))) out.push(w);
  }
  return out.slice(0, 30);
}
export function searchFor(words) {
  const from = words.filter(w => w.startsWith("from:")), text = words.filter(w => !w.startsWith("from:")).map(w => `subject:"${w}"`);
  return `{${[...text, ...from].join(" ")}}`; // braces mean "any of these" in Gmail
}
/** The same test on a stored email, for the demo. */
export const matches = (m, words) => words.some(w => w.startsWith("from:") ? m.service === w.slice(5) : ` ${normalise(m.subject)} `.includes(` ${normalise(w)} `));

const traits = m => [...features(normalise(m.subject, m.name)), ...(m.service ? ["from:" + m.service] : [])];

export class CategoryModel {
  /** answers: [{subject, name, service, yes}] */
  constructor(category, answers) {
    const t = TEMPLATES.find(x => x.name === category.template), data = [];
    const add = (l, y, w) => { for (const s of l) data.push([traits(typeof s === "string" ? {subject: s} : s), y, w]); };
    add(category.words.filter(w => !w.startsWith("from:")), 1, 1);
    add(t?.yes ?? [], 1, 1);
    add(t?.no ?? [], 0, 1);
    // Everyday mail as a weak background, unless the template says those are what the user wants.
    if (t) add(EXAMPLES.other.filter(s => !matches({subject: s}, category.words)), 0, 0.4);
    for (const a of answers) add([a], a.yes ? 1 : 0, 4);
    this.w = new Map();
    this.bias = 0.4; // Gmail already matched a keyword, so lean towards yes
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let epoch = 0; epoch < 40; epoch++) {
      for (let i = data.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [data[i], data[j]] = [data[j], data[i]]; }
      const rate = 0.4 / (1 + epoch * 0.1);
      for (const [f, y, weight] of data) {
        const g = Math.min(1, rate * weight) * (y - this.score(f)) / Math.sqrt(f.length || 1);
        for (const x of f) { const w = this.w.get(x) ?? 0; this.w.set(x, w + g - 0.0005 * rate * w); }
      }
    }
  }
  score(f) {
    let z = 0;
    for (const x of f) z += this.w.get(x) ?? 0;
    return 1 / (1 + Math.exp(-(this.bias + z * 2 / Math.sqrt(f.length || 1))));
  }
  /** 0 to 1: how likely the email belongs. */
  chance(m) { return this.score(traits(m)); }
}

/** Sort a category's emails into {inside, outside, ask}. */
export function sortCategory(category, mail, answers) {
  const mine = answers.filter(a => a.cat === category.key), byId = new Map(mine.map(a => [a.id, a.yes])), model = new CategoryModel(category, mine);
  const inside = [], outside = [];
  for (const m of mail) {
    const said = byId.get(m.id), p = said === undefined ? model.chance(m) : said ? 1 : 0;
    // Spam stays out unless the user says otherwise: fake tickets and invoices are common.
    ((said ?? (p >= 0.5 && m.role !== "junk")) ? inside : outside).push({...m, p, said});
  }
  const newest = (a, b) => b.date - a.date, seen = new Set();
  const ask = [...inside, ...outside].filter(m => m.said === undefined && m.role !== "junk" && m.p > 0.25 && m.p < 0.75)
    .sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5))
    .filter(m => { const k = m.service + normalise(m.subject, m.name); return !seen.has(k) && seen.add(k); }).slice(0, 3);
  return {inside: inside.sort(newest), outside: outside.sort(newest), ask, taught: mine.length};
}

/** Senders worth searching in full, because the user confirmed their emails belong here. */
export function suggestSenders(category, answers) {
  const count = new Map();
  for (const a of answers) if (a.cat === category.key && !a.service.includes("@")) count.set(a.service, (count.get(a.service) ?? 0) + (a.yes ? 1 : -1));
  return [...count].filter(([s, n]) => n > 0 && !category.words.includes("from:" + s)).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([s]) => s);
}
