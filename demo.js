// Made-up mail for "See a demo". The companies are invented.
const DAY = 86400;
const SERVICES = [
  ["Pasarloka", "pasarloka.co.id", [[2300, "Selamat datang di Pasarloka"], [900, "Atur ulang kata sandi kamu"], [899, "Kata sandi berhasil diubah"], [30, "Kode OTP Pasarloka"]]],
  ["Fernway", "fernway.com", [[1900, "Welcome to Fernway"], [1200, "Your Fernway account has been deleted", "trash"]]],
  ["Tidepool Music", "tidepoolmusic.com", [[2100, "Thanks for signing up"], [1500, "Reset your password"], [640, "Reset your password"], [12, "New sign-in to your account"]]],
  ["Kitebox", "kitebox.io", [[1700, "Verify your email address"], [1690, "Welcome to Kitebox"], [1100, "Your account has been permanently deleted"], [300, "Welcome to Kitebox"]]],
  ["Bluntpencil", "bluntpencil.app", [[1400, "Confirm your account"]]],
  ["Halfmoon Travel", "halfmoontravel.com", [[1300, "Your account was created successfully"], [420, "Request to delete your account"]]],
  ["Gudang Kopi", "gudangkopi.id", [[1000, "Terima kasih telah mendaftar"], [200, "Akun kamu telah dihapus"]]],
  ["Parcelwise", "parcelwise.net", [[5, "Your account has been closed - verify now", "junk"]]],
  ["Northlight Bank", "northlightbank.com", [[2000, "Welcome to Northlight Bank"], [90, "Password reset request"], [90, "Your password was changed"], [20, "Your account statement is ready"]]],
  ["Studyhall", "studyhall.org", [[800, "Welcome aboard"], [8, "Forgot your password?"]]],
  ["Papercrane", "papercrane.co", [[1500, "Welcome to Papercrane"], [260, "So long, and take care"]]],
  ["Mossgarden", "mossgarden.shop", [[700, "It's official, you're one of us"]]],
  ["Google", "google.com", [[500, "You shared some Google Account data with Lanternfish"], [40, "You shared some Google Account data with Stackpress Inc"]]],
  ["Oddsocks", "oddsocks.shop", [[400, "Welcome to our newsletter"], [60, "Changes to our account terms"]]],
  ["Stackpress", "stackpress.dev", [[600, "Two-factor authentication enabled"], [3, "Your login code"]]],
];
// Mail the demo searches when a category is made.
const INBOX = [
  ["Skylark Air", "skylarkair.com", [[200, "Your flight booking is confirmed: Jakarta to Denpasar"], [172, "Online check-in is now open"], [171, "Your boarding pass"], [95, "Your e-ticket receipt SK4471"], [64, "Flight schedule change for SK212"], [30, "Fly more for less: flights from $19"], [9, "Double miles on every flight in January"]]],
  ["Jelajah", "jelajah.co.id", [[140, "E-tiket penerbangan Jakarta Singapura"], [120, "Promo tiket pesawat akhir tahun"], [70, "Voucher hotel kamu di Bandung"], [20, "Perubahan jadwal penerbangan kamu"]]],
  ["Maya", "maya.friend@example.net", [[139, "Fwd: our flight details for Singapore"]]],
  ["Harbour House", "harbourhouse.com", [[71, "Your hotel check-in is tomorrow"], [66, "Thank you for staying with us"]]],
  ["Standup Bot", "teambot.dev", [[4, "Weekly team check-in"]]],
  ["Pasarloka", "pasarloka.co.id", [[50, "Pesanan kamu sudah dikirim"], [48, "Paket kamu sudah sampai"], [15, "Order now and save 30%"]]],
  ["Northlight Bank", "northlightbank.com", [[33, "Your monthly statement is ready"], [12, "Payment received"]]],
  ["Tidepool Music", "tidepoolmusic.com", [[25, "Your subscription will renew soon"], [24, "Your receipt from Tidepool Music"]]],
];
export function demoInbox() {
  const now = Math.floor(Date.now() / 1000);
  return INBOX.flatMap(([name, service, l], i) => l.map(([d, subject], j) => ({id: `inbox${i}-${j}`, service, name, subject, role: "mail", date: now - d * DAY})));
}

export async function fillDemo(store) {
  const now = Math.floor(Date.now() / 1000), mail = [];
  for (const [name, service, list] of SERVICES) for (const [days, subject, role = "mail"] of list)
    mail.push({id: "demo" + mail.length, service, name, subject, role, date: now - days * DAY + mail.length * 60, ...(subject.startsWith("So long") && {body: 1})});
  await store.put(mail);
  await store.meta("email", "you@example.com");
  await store.replace("linked", ["Tidepool Music", "Cloudberry"].map(name => ({key: name.toLowerCase().replace(" ", ""), name})));
  await store.add("scans", {date: now, read: mail.length, registered: ["Kitebox", "Pasarloka", "Tidepool Music"], deleted: ["Fernway", "Gudang Kopi"], check: ["Halfmoon Travel", "Papercrane"]});
}
