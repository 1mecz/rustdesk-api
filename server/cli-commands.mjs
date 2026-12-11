// Rescue commands run from the server's shell (docker compose exec admin node server/cli.mjs …).
// Used by the running server (through /cli-api, see cli.mjs) and directly on data.json when it is stopped.
import crypto from 'node:crypto';

export const CLI_HELP = `Použití: node server/cli.mjs <příkaz> [argumenty]

  users                       vypíše uživatele (správce, OTP, zablokovaní)
  otp-off <uživatel>          vypne dvoufázové ověření (OTP) uživateli
  password <uživatel> [heslo] nastaví nové heslo (bez hesla vygeneruje náhodné)
  admin <uživatel>            udělá z uživatele správce a odblokuje ho
  unlock                      zruší dočasnou blokaci přihlašování po špatných pokusech

V Dockeru:  docker compose exec admin node server/cli.mjs otp-off admin`;

const findUser = (db, name) => {
  const n = String(name || '').trim().toLowerCase();
  if (!n) throw new Error('Chybí jméno uživatele.');
  const u = db.users.find((x) => x.username.toLowerCase() === n);
  if (!u) throw new Error(`Uživatel "${name}" neexistuje. Seznam: node server/cli.mjs users`);
  return u;
};
const dropSessions = (db, u) => { db.tokens = db.tokens.filter((t) => t.userId !== u.id); };

// Returns { text, changed }. `unlock` is a callback that clears the in-memory login lock (running server only).
export async function runCliCommand(db, hasher, cmd, args = [], { unlock } = {}) {
  switch (cmd) {
    case 'users': {
      const rows = db.users.map((u) => `${u.username.padEnd(20)} ${u.isAdmin ? 'správce ' : 'uživatel'}  ${u.totpSecret ? 'OTP zapnuté' : '           '}  ${u.status === 0 ? 'zablokovaný' : ''}`.trimEnd());
      return { text: rows.join('\n') || 'Žádní uživatelé.', changed: false };
    }
    case 'otp-off': {
      const u = findUser(db, args[0]);
      const had = !!u.totpSecret;
      delete u.totpSecret; delete u.totpLastStep; delete u.totpPending;
      return { text: had ? `Dvoufázové ověření pro "${u.username}" je vypnuté. Přihlásí se jen heslem.` : `"${u.username}" dvoufázové ověření zapnuté neměl.`, changed: had };
    }
    case 'password': {
      const u = findUser(db, args[0]);
      const pw = args[1] ? String(args[1]) : crypto.randomBytes(6).toString('base64url');
      if (pw.length < 4) throw new Error('Heslo musí mít aspoň 4 znaky.');
      u.password = await hasher.hash(pw);
      dropSessions(db, u);
      return { text: `Nové heslo pro "${u.username}": ${pw}\nVšechna jeho přihlášení byla odhlášena.`, changed: true };
    }
    case 'admin': {
      const u = findUser(db, args[0]);
      u.isAdmin = true; u.status = 1;
      return { text: `"${u.username}" je správce a může se přihlásit.`, changed: true };
    }
    case 'unlock': {
      if (!unlock) return { text: 'Server neběží – blokace se ztratí sama při jeho spuštění.', changed: false };
      unlock();
      return { text: 'Blokace přihlašování zrušena.', changed: false };
    }
    default:
      throw new Error(cmd ? `Neznámý příkaz "${cmd}".\n\n${CLI_HELP}` : CLI_HELP);
  }
}
