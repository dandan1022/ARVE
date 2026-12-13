const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const test = require('node:test');

const code = fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'Index.html'), 'utf8');
const form = {
  email: 'sample@example.test',
  name: 'Sample Customer',
  phone: '09123456789',
  password: 'Example1*Password',
  birthdate: '2000-01-01'
};

function harness(options = {}) {
  const state = {
    now: 0, entries: new Map(), messages: [], errors: [],
    sendImplementation: options.sendImplementation || null
  };
  const cache = {
    get(key) {
      const entry = state.entries.get(key);
      if (!entry) return null;
      if (entry.expiresAt <= state.now) {
        state.entries.delete(key);
        return null;
      }
      return entry.value;
    },
    put(key, value, ttl) {
      state.entries.set(key, { value, ttl, expiresAt: state.now + ttl * 1000 });
    },
    remove(key) { state.entries.delete(key); }
  };
  const context = vm.createContext({
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (algorithm, value) => Array.from(crypto.createHash(algorithm).update(value).digest()),
      getUuid: () => crypto.randomUUID()
    },
    CacheService: { getScriptCache: () => cache },
    MailApp: {
      sendEmail(message) {
        state.messages.push(message);
        if (state.sendImplementation) state.sendImplementation(message);
      }
    },
    console: {
      error: message => state.errors.push(message)
    }
  });
  vm.runInContext(code, context, { filename: 'Code.gs' });
  // Isolate email behavior from independently implemented storage/address/hash code.
  context.deliveryAddress_ = () => ({
    address: 'House 1, Sample Street, Sample City, Philippines', addressDetails: null
  });
  context.sheet_ = () => ({ getDataRange: () => ({ getValues: () => [['Account ID', 'Email']] }) });
  context.passwordHash_ = () => 'opaque-password-hash';
  return { state, cache, context };
}

function cooldownKey(context) { return 'signup_cooldown_' + context.key_(form.email); }
function pendingEntries(state) { return [...state.entries.keys()].filter(key => key.startsWith('signup_pending_')); }

test('successful signup sends one email, returns a challenge, and keeps the 90-second throttle', () => {
  const { state, cache, context } = harness();
  const result = context.sendSignupCode(form);
  assert.equal(result.ok, true);
  assert.match(result.challenge, /^[a-f0-9-]{72}$/i);
  assert.equal(state.messages.length, 1);
  assert.equal(state.messages[0].to, form.email);
  const verificationCode = state.messages[0].body.match(/code is (\d{6})\./)[1];
  assert.equal(JSON.stringify(result).includes(verificationCode), false);
  assert.equal(state.entries.get(cooldownKey(context)).ttl, 90);
  const pending = JSON.parse(cache.get(pendingEntries(state)[0]));
  assert.equal(Object.hasOwn(pending, 'code'), false);
  assert.equal(JSON.stringify(pending).includes(verificationCode), false);
  assert.throws(() => context.sendSignupCode(form), /wait 90 seconds/);
  assert.equal(state.messages.length, 1);
  assert.equal(state.errors.length, 0);
});

test('failed send removes its pending challenge and logs a redacted reason plus reference', () => {
  let verificationCode;
  const { state, cache, context } = harness({ sendImplementation(message) {
    verificationCode = message.body.match(/code is (\d{6})\./)[1];
    throw new Error('Service invoked too many times for one day: email. Recipient ' +
      message.to.toUpperCase() + '; code ' + verificationCode + '; password ' + form.password);
  }});
  let failure;
  try { context.sendSignupCode(form); } catch (error) { failure = error; }
  assert.ok(failure);
  assert.match(failure.message, /try again after 30 seconds/);
  assert.match(failure.message, /Reference: MAIL-[A-F0-9]{8}\./);
  assert.equal(pendingEntries(state).length, 0);
  assert.equal(cache.get(cooldownKey(context)), 'failed');
  assert.equal(state.entries.get(cooldownKey(context)).ttl, 30);
  assert.equal(state.errors.length, 1);
  const log = JSON.parse(state.errors[0]);
  assert.equal(log.event, 'signup_mail_failed');
  assert.match(log.error, /Service invoked too many times for one day: email/);
  assert.ok(failure.message.includes(log.reference));
  for (const secret of [form.email, form.email.toUpperCase(), verificationCode, form.password]) {
    assert.equal(state.errors[0].includes(secret), false);
    assert.equal(failure.message.includes(secret), false);
  }
});

test('failed sends cannot be retried immediately, but may retry after 30 seconds', () => {
  const { state, context } = harness({ sendImplementation() { throw new Error('Mail service temporarily unavailable'); } });
  assert.throws(() => context.sendSignupCode(form), /try again after 30 seconds/);
  assert.throws(() => context.sendSignupCode(form), /wait up to 30 seconds/);
  state.now = 29000;
  assert.throws(() => context.sendSignupCode(form), /wait up to 30 seconds/);
  assert.equal(state.messages.length, 1);
  state.now = 30000;
  state.sendImplementation = null;
  assert.equal(context.sendSignupCode(form).ok, true);
  assert.equal(state.messages.length, 2);
  assert.equal(state.entries.get(cooldownKey(context)).ttl, 90);
  assert.equal(pendingEntries(state).length, 1);
});

test('repeated delivery failures continue to enforce a bounded retry delay', () => {
  const { state, context } = harness({ sendImplementation() { throw new Error('Authorization is required'); } });
  assert.throws(() => context.sendSignupCode(form), /try again after 30 seconds/);
  state.now = 30000;
  assert.throws(() => context.sendSignupCode(form), /try again after 30 seconds/);
  assert.throws(() => context.sendSignupCode(form), /wait up to 30 seconds/);
  assert.equal(state.messages.length, 2);
  assert.equal(pendingEntries(state).length, 0);
});

test('UI failures display the server message and scroll it into view', () => {
  const start = html.indexOf('function fail(err){');
  const end = html.indexOf("let signupChallenge='';", start);
  assert.ok(start >= 0 && end > start);
  const scrollCalls = [];
  const node = { textContent: '', scrollIntoView: options => scrollCalls.push(JSON.parse(JSON.stringify(options))) };
  const context = vm.createContext({
    $: id => { assert.equal(id, 'status'); return node; },
    status: message => { node.textContent = message; }
  });
  vm.runInContext(html.slice(start, end), context);
  context.fail({ message: 'Could not send the verification email. Reference: MAIL-ABCDEF12.' });
  assert.match(node.textContent, /MAIL-ABCDEF12/);
  assert.deepEqual(scrollCalls, [{ block: 'nearest' }]);
  context.fail(undefined);
  assert.equal(node.textContent, 'Something went wrong. Please try again.');
});
