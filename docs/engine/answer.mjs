// Question in, checked answer out. Runs unchanged in the browser and in Node.
import { normalize, detectLanguage, numbersIn, orderIds } from './normalize.mjs';
import { compileLexicon, analyze, buildIndex, bm25, vectors, hybrid, confidences, buildExamples, nearestExamples } from './search.mjs';
import { TOOLS, get_order_status, get_driver_info, check_compensation, check_cancellation, priceOf, hours, riyals } from './tools.mjs';
import { checkAnswer, isActive } from './check.mjs';
import { assess, asksForPerson, asksAboutOthers, hasContact, hasPrivateNumber, isUnrequestedCode, requestedAction, safeEcho, withoutContacts } from './safety.mjs';
import { hazard } from './hazard.mjs';
import { buildSpelling } from './spelling.mjs';

const MAX_CONTEXT = 4;
const SIZES = { small: 'size_small', medium: 'size_medium', large: 'size_large' };
const TYPES = ['nonpotable', 'treated', 'potable'];
const ROLES = { s: 'summary', p: 'step', c: 'condition', n: 'next' };

export function createEngine(kb, config) {
  const lex = compileLexicon(config.lexicon);
  // Status and dates are filtered here, before anything is scored.
  const live = kb.passages.filter((p) => isActive(p, config.snapshotDate));
  const passages = new Map(live.map((p) => [p.ref, p]));
  const facts = new Map(live.flatMap((p) => p.variants.ar.facts.map((f) => [f.id, p.ref])));
  const index = { ar: buildIndex(live, 'ar', lex), en: buildIndex(live, 'en', lex) };
  const examples = buildExamples(config.examples, lex);
  // Words of topic questions and policies. Off-topic examples do not count as known vocabulary.
  const vocabulary = new Map();
  for (const lang of ['ar', 'en']) for (const t of index[lang].df.keys()) vocabulary.set(t, 2);
  for (const r of examples.rows) {
    if (r.route === 'refuse:out_of_scope') continue;
    for (const k of r.f.keys()) if (k[0] === 'w') vocabulary.set(k.slice(1), (vocabulary.get(k.slice(1)) ?? 0) + 1);
  }
  const intents = new Map(config.intents.map((i) => [i.id, i]));
  return { kb, config, rules: kb.rulebook.rules, lex, passages, facts, index, examples, vocabulary, intents, settings: config.settings, correct: spellingOf(live, config) };
}

function spellingOf(passages, config) {
  const targets = new Map();
  const known = new Set(['en', 'ar'].flatMap((l) => config.lexicon.stop[l].flatMap((w) => normalize(w).split(' '))));
  const add = (text, target) => { for (const w of normalize(text.replaceAll('*', '')).split(' ')) { known.add(w); if (target) targets.set(w, (targets.get(w) ?? 0) + 1); } };
  for (const p of passages) for (const v of Object.values(p.variants)) { add(v.title, true); v.aliases.forEach((x) => add(x, true)); v.facts.forEach((f) => add(f.text, true)); }
  for (const [name, c] of Object.entries(config.lexicon.concepts)) [...(c.ar ?? []), ...(c.en ?? [])].forEach((x) => add(x, name !== 'out_of_scope'));
  for (const [route, text] of config.examples) add(text, !route.startsWith('refuse'));
  config.lexicon.real_words.forEach((w) => add(w, false));
  return buildSpelling(known, targets);
}


// ---------- routing helpers ----------

function cueScore(cue, concepts, lex) {
  let score = 0;
  for (const token of cue.split(' ')) {
    if (token.startsWith('!')) { if (concepts.has(token.slice(1))) return 0; continue; }
    if (!concepts.has(token)) return 0;
    score += lex.concepts[token].weight;
  }
  return score;
}

const bestCue = (cues, concepts, lex) => Math.max(0, ...(cues ?? []).map((c) => cueScore(c, concepts, lex)));

function firstMatch(rows, concepts, lex) {
  let best = null;
  for (const row of rows) {
    const score = bestCue(row.cues, concepts, lex);
    if (score > 0 && (!best || score > best.score)) best = { row, score };
  }
  return best?.row ?? null;
}

const isGeneric = (name, lex) => lex.generic.has(name);

function specificConcepts(a, lex) {
  return [...a.concepts.keys()].filter((c) => !isGeneric(c, lex));
}

function unknownWords(a) {
  const covered = new Set();
  for (const positions of a.concepts.values()) positions.forEach((i) => covered.add(i));
  return a.content.filter((w) => !covered.has(w.i) && !/^\d+$/.test(w.word)).length;
}

// Share of the question's words that appear in no policy, example or lexicon entry.
function strangeness(a, engine) {
  if (!a.content.length) return 0;
  const covered = new Set();
  for (const [name, positions] of a.concepts) if (name !== 'out_of_scope') positions.forEach((i) => covered.add(i));
  const own = engine.skipExample ? 1 : 0;
  const strange = a.content.filter((w) => !covered.has(w.i) && !/^\d+$/.test(w.word) && (engine.vocabulary.get(w.stem) ?? 0) <= own);
  return strange.length / a.content.length;
}

// ---------- values read from the question ----------

function slotsOf(query, a, rules) {
  const t = a.normalized;
  const slots = {};
  const h = t.match(/(\d{1,3}) ?(?:ساعه|ساعات|hours?|hrs?|h)(?= |$)/) ?? t.match(/(?:ساعه|ساعات) (\d{1,3})(?= |$)/);
  if (h) slots.hours = Number(h[1]);
  if (/(?:^| )(?:ال|ل)?ساعتين(?= |$)/.test(t) || /(?:^| )two hours/.test(t)) slots.hours = 2;
  const nums = numbersIn(query).map(Number);
  for (const [size, rule] of Object.entries(SIZES)) {
    if (nums.includes(rules[rule].value) && slots.hours !== rules[rule].value) slots.size = size;
  }
  if (!slots.size) {
    for (const size of Object.keys(SIZES)) if (a.concepts.has(`size_${size}`)) slots.size = size;
  }
  slots.type = TYPES.find((type) => a.concepts.has(type));
  return slots;
}

// ---------- computed lines ----------

// Every value in a computed line is derived again here when the line is checked.
function derive(computed, engine) {
  const { rules, config } = engine;
  const { id, input } = computed;
  const order = input.orderId ? config.orders[input.orderId] : null;
  if (input.orderId && !order) return null;
  if (id.startsWith('status_')) return get_order_status(order, rules);
  if (id.startsWith('driver_')) return get_driver_info(order);
  if (id.startsWith('comp_')) {
    const r = check_compensation(order, rules);
    return id === `comp_${r.reason}` ? r : null;
  }
  if (id.startsWith('cancel_')) {
    const r = check_cancellation(order, rules);
    return id === `cancel_${r.reason}` ? r : null;
  }
  if (id === 'delay_meets') return input.hours >= rules.comp_delay_hours.value ? { hours: input.hours } : null;
  if (id === 'delay_below') return input.hours < rules.comp_delay_hours.value ? { hours: input.hours } : null;
  if (id === 'price_exact') return { waterType: input.waterType, size: input.size, price: priceOf(rules, input.waterType, input.size) };
  if (id === 'litres_exact') return { size: input.size, litres: rules[SIZES[input.size]].value * rules.liters_per_ton.value };
  return null;
}

function renderComputed(computed, locale, engine) {
  const template = engine.config.computed[computed.id]?.[locale];
  const params = derive(computed, engine);
  if (!template || !params) return null;
  const labels = engine.config.labels;
  return template.replace(/\{(\w+):?(\w+)?\}/g, (_, a, b) => {
    if (a === 'rule') return engine.rules[b][locale];
    if (a === 'hours') return hours(params[b], locale);
    if (a === 'money') return riyals(params[b], locale);
    if (a === 'number') return Number(params[b]).toLocaleString('en-US');
    if (a === 'size') return engine.rules[SIZES[params[b]]][locale];
    if (a === 'sizeof') return `${engine.rules[SIZES[params[b]]].value}-ton`;
    if (a === 'label') return labels[b][String(params[b])][locale];
    return String(params[a]);
  });
}

// ---------- building the answer ----------

const factSpec = (engine, token, role) => {
  const [factId, override] = token.split(':');
  const ref = engine.facts.get(factId);
  if (!ref) return null;
  const own = engine.passages.get(ref).variants.ar.facts.find((f) => f.id === factId).role;
  return { role: ROLES[role ?? override] ?? own, factId, refs: [ref] };
};

const factSpecs = (engine, tokens, role) => tokens.map((t) => factSpec(engine, t, role)).filter(Boolean);

function contextOf(specs, first = []) {
  return [...new Set([...first, ...specs.flatMap((s) => s.refs ?? [])])];
}

function render(plan, locale, engine) {
  const { config, passages } = engine;
  const blocks = plan.specs.map((s) => {
    if (s.factId) return { ...s, text: passages.get(s.refs[0])?.variants[locale].facts.find((f) => f.id === s.factId)?.text ?? '' };
    if (s.computed) return { ...s, text: renderComputed(s.computed, locale, engine) ?? '' };
    return { ...s, text: config.messages[s.messageId][locale] };
  });
  const deps = {
    passages: new Map(engine.kb.passages.map((p) => [p.ref, p])),
    orders: config.orders,
    date: config.snapshotDate,
    renderComputed: (b, l) => renderComputed(b.computed, l, engine),
  };
  const checks = checkAnswer(blocks, locale, plan.given, deps);
  if (!checks.ok) {
    // Fail closed: nothing unchecked reaches the page.
    const text = config.messages.blocked[locale];
    return { ...plan, plan, kind: 'refuse', reason: 'blocked', locale, title: config.messages.refuse_title[locale],
      blocks: [{ role: 'limit', messageId: 'blocked', text }], citedRefs: [], checks, blocked: true };
  }
  const citedRefs = [...new Set(blocks.flatMap((b) => b.refs ?? []))];
  const clarification = plan.clarification && {
    ...plan.clarification,
    choices: plan.clarification.choices.map((c) => ({ ...c, label: c.labels[locale] })),
  };
  return { ...plan, plan, clarification, locale, title: titleOf(plan, locale, engine), blocks, citedRefs, checks, blocked: false };
}

function titleOf(plan, locale, engine) {
  const { config, intents } = engine;
  if (plan.kind === 'answer') return (config.messages[`${plan.limitId}_title`] ?? intents.get(plan.intent).title)[locale];
  if (plan.kind === 'tool') return config.messages[`tool_${plan.tool.name}`][locale].replace('{id}', plan.tool.args.orderId);
  const m = config.messages;
  return (m[`gap_${plan.gapId}_title`] ?? m[`${plan.limitId}_title`] ?? m[`refuse_title_${plan.limitId}`] ?? m[`refuse_title_${plan.kind === 'refuse' ? plan.reason : ''}`] ?? m[`${plan.kind}_title`])[locale];
}

function base(query, a, locale, engine, extra) {
  return { query: undefined, kind: 'refuse', reason: null, intent: null, domain: null, tool: null, clarification: null,
    specs: [], given: [], ranked: [], confidence: 0, locale, ...extra };
}

function intentPlan(id, ctx, engine) {
  const intent = engine.intents.get(id);
  const { slots, a, ranked, conf, locale } = ctx;
  const specs = factSpecs(engine, intent.facts);
  // Water that looks or smells wrong: say not to drink it before listing the steps.
  if (intent.notice) specs.unshift({ role: 'limit', messageId: intent.notice });
  if (slots.hours !== undefined && ['compensation', 'late_delivery', 'late_cancel_choice'].includes(id) && a.concepts.has('delay')) {
    const meets = slots.hours >= engine.rules.comp_delay_hours.value;
    specs.unshift({ role: 'verdict', computed: { id: meets ? 'delay_meets' : 'delay_below', input: { hours: slots.hours } }, refs: ['DLY-3'] });
  }
  if (id === 'prices' && slots.type && slots.size) {
    specs.unshift({ role: 'verdict', computed: { id: 'price_exact', input: { waterType: slots.type, size: slots.size } }, refs: ['PAY-2'] });
  }
  if (id === 'tanker_sizes' && slots.size) {
    specs.unshift({ role: 'verdict', computed: { id: 'litres_exact', input: { size: slots.size } }, refs: ['WAT-6'] });
  }
  return base(null, a, locale, engine, { kind: 'answer', intent: id, domain: intent.domain, limitId: intent.notice, specs: intent.notice ? [...specs, { role: 'referral', messageId: 'no_report_sent' }] : specs, given: contextOf(specs, [intent.anchor]).slice(0, MAX_CONTEXT), ranked, confidence: conf });
}

function refusePlan(reason, messageId, facts, ctx, engine, extra = {}) {
  const context = factSpecs(engine, facts ?? []);
  const specs = [{ role: 'limit', messageId }, ...context];
  return base(null, ctx.a, ctx.locale, engine, { kind: 'refuse', reason, limitId: messageId, specs, given: contextOf(context), ranked: ctx.ranked ?? [], confidence: ctx.conf ?? 0, ...extra });
}

function escalatePlan(row, factsOverride, ctx, engine, before = []) {
  const context = factSpecs(engine, factsOverride ?? row.facts);
  const specs = [{ role: 'limit', messageId: row.message }, ...before, ...context, ...(ctx.hidden ? [{ role: 'referral', messageId: 'hidden_numbers' }] : []), { role: 'referral', messageId: 'no_report_sent' }];
  return base(null, ctx.a, ctx.locale, engine, { kind: 'escalate', reason: row.id, limitId: row.message, specs, given: contextOf([...before, ...context]), ranked: ctx.ranked ?? [] });
}

function clarifyPlan(id, choices, ctx, engine, extra = {}) {
  const messageId = engine.config.messages[`clarify_${id}`] ? `clarify_${id}` : 'clarify_generic';
  return base(null, ctx.a, ctx.locale, engine, {
    kind: 'clarify', reason: id, specs: [{ role: 'question', messageId }],
    clarification: { id, choices }, ranked: ctx.ranked ?? [], confidence: ctx.conf ?? 0, ...extra,
  });
}

const intentChoice = (id, engine, labels) => ({ intent: id, labels: labels ?? engine.intents.get(id).title });

function toolPlan(name, orderId, ctx, engine) {
  const order = engine.config.orders[orderId];
  const result = TOOLS[name](order, engine.rules);
  const line = (id, extra = []) => ({ role: 'verdict', computed: { id, input: { orderId } }, refs: [orderId, ...extra] });
  let specs;
  if (name === 'get_order_status') {
    specs = [
      line('status_main'),
      { ...line(result.delayHours > 0 ? 'status_late' : 'status_ontime'), role: 'condition' },
      { ...line(`status_receipt_${result.received ? 'yes' : 'no'}`), role: 'condition' },
      ...factSpecs(engine, result.delayHours >= engine.rules.comp_delay_hours.value ? ['DLY-3a', 'DLY-7a'] : ['TRK-1c'], 'c'),
    ];
  } else if (name === 'get_driver_info') {
    specs = [line('driver_main'), ...factSpecs(engine, ['DRV-1b', 'PRV-3b'], 'c')];
  } else if (name === 'check_cancellation') {
    specs = [cancelLine(orderId, engine), ...factSpecs(engine, CANCEL_FACTS[result.reason])];
  } else {
    const facts = { eligible: ['DLY-4a', 'DLY-4b', 'DLY-5a:n'], below_limit: ['DLY-3a', 'DLY-3b'], on_time: ['DLY-3a', 'DLY-1a'], excluded_cause: ['DLY-6a'] }[result.reason];
    specs = [line(`comp_${result.reason}`, [result.clause]), ...factSpecs(engine, facts).map((s) => (s.role === 'next' ? s : { ...s, role: 'condition' }))];
  }
  return base(null, ctx.a, ctx.locale, engine, { kind: 'tool', intent: name, domain: 'tracking', tool: { name, args: { orderId }, result }, specs, given: contextOf(specs), ranked: [] });
}

const CANCEL_FACTS = { fee: ['CAN-2b:c', 'CAN-4a', 'CAN-4b', 'CAN-4c'], free: ['CAN-4a', 'CAN-4b', 'CAN-4c'], free_late: ['DLY-7b:c', 'CAN-4a', 'CAN-4b', 'CAN-4c'], completed: ['CAN-3a:c', 'REF-2a:c', 'COM-2a:c'] };

function cancelLine(orderId, engine) {
  const r = check_cancellation(engine.config.orders[orderId], engine.rules);
  return { role: 'verdict', computed: { id: `cancel_${r.reason}`, input: { orderId } }, refs: [orderId, r.clause] };
}

function orderChoices(tool, engine) {
  return Object.keys(engine.config.orders).map((id) => ({ orderId: id, tool, labels: { ar: id, en: id } }));
}

// ---------- the decision ----------

// Which referral each level of the safety gate leads to. Suspicious water with nobody affected gets the quality steps.
const HAZARD_ROWS = { danger: 'driver_threat', illness: 'health_risk', misconduct: 'driver_misconduct' };

function plan(query, locale, context, engine) {
  const { config, lex, rules, settings } = engine;
  // "Sick of waiting" is annoyance, not illness. A sick driver is a delay, and a black tank says nothing about its water.
  const plain = (t) => t.replace(/(?<=^| )sick (?:and tired )?of(?= |$)/, 'tired of').replace(/(?<=^| )driver (?:is|was|got) (?:sick|ill)(?= |$)/, 'driver is away').replace(/(خزان\S*) (?:ال|لونه )?اسود(?= |$)/g, '$1').replace(/(?<=^| )black (?=tanks?(?= |$))/g, '');
  const text = plain(engine.correct(withoutContacts(query)));
  const a = analyze(text, lex);
  const ctx = { a, locale, slots: slotsOf(withoutContacts(query), a, rules), hidden: hasPrivateNumber(query) };
  const has = (c) => a.concepts.has(c);
  const ids = orderIds(withoutContacts(query));
  const known = ids.filter((id) => Object.hasOwn(config.orders, id));
  const pending = context?.pending ?? null;
  const row = (id) => config.escalations.find((e) => e.id === id);
  // Asks one question, and never the same one twice in a row.
  const ask = (id) => {
    if (pending?.id === id) return refusePlan('unresolved', 'unresolved', ['COM-7b'], ctx, engine);
    if (id === 'order_id') return clarifyPlan(id, orderChoices('get_order_status', engine), ctx, engine);
    return clarifyPlan(id, config.clarifications.find((c) => c.id === id).choices.map((c) => intentChoice(c.intent, engine, c.label)), ctx, engine);
  };
  const gapOf = (id, extra) => { const g = config.gaps.find((x) => x.id === id); return refusePlan(g.reason, g.message, g.facts, ctx, engine, { gapId: g.id, ...extra }); };

  // 1. Danger, private numbers, unsafe requests and account problems. These run on every message, also on a reply to a question.
  const cued = firstMatch(config.escalations, a.concepts, lex)?.id;
  // A corrected spelling may reveal a danger. It never turns a question into an accusation.
  const respelled = assess(text);
  const risk = assess(query) ?? (['health_risk', 'driver_threat', 'account_security'].includes(respelled) ? respelled : null);
  const danger = risk === 'unsafe' ? null : hazard(plain(normalize(query))) ?? hazard(text);
  const found = danger && HAZARD_ROWS[danger.level];
  if (found && !(danger.level === 'misconduct' && risk)) return escalatePlan(row(found), row(found).kinds?.[danger.kind] ?? null, ctx, engine);
  if (risk && risk !== 'unsafe' && (!ctx.hidden || risk !== 'disputed_charge')) return escalatePlan(row(risk), null, ctx, engine);
  if (ctx.hidden || (hasContact(query) && !a.normalized) || (has('secret_value') && risk !== 'unsafe')) return refusePlan('private_data', 'private_input', ['ACC-8a'], ctx, engine);
  if (risk === 'unsafe' || has('unsafe')) return refusePlan('unsafe', 'unsafe', [], ctx, engine);
  if (cued && cued !== 'account_action' && cued !== 'human_request') return escalatePlan(row(cued), null, ctx, engine);
  if (danger) return intentPlan('quality_problem', ctx, engine);
  if (isUnrequestedCode(a.normalized)) return intentPlan('account_safety', ctx, engine);
  if (asksAboutOthers(a.normalized)) return gapOf('other_customer');

  // 2. A reply to the question the assistant asked, only if it really is one. Anything else is a new question.
  if (pending) {
    const resolved = resolvePending(pending, ids, ctx, engine);
    if (resolved) return resolved;
  }

  if (ids.length && !known.length) return refusePlan('unknown_order', 'unknown_order', ['TRK-1a', 'TRK-1b'], ctx, engine);

  // 3. Requests only a person or the customer can carry out.
  if (/^(?:(?:hi|hello|hey|thanks|thank|you|good|morning|evening|there|السلام|عليكم|ورحمه|الله|وبركاته|سلام|مرحبا|مرحبتين|هلا|هلا والله|اهلا|صباح|مساء|الخير|النور|شكرا|مشكور|مشكورين|يعطيك|يعطيكم|العافيه|تسلم|والله|جزيلا|لك|لكم) ?)+$/.test(a.normalized)) {
    return base(null, a, locale, engine, { kind: 'welcome', limitId: /شكر|مشكور|تسلم|thank/.test(a.normalized) ? 'thanks' : 'welcome', specs: [{ role: 'limit', messageId: /شكر|مشكور|تسلم|thank/.test(a.normalized) ? 'thanks' : 'welcome' }] });
  }
  const anchored = ANCHORS.some(has) || ids.length > 0;
  const unrelated = has('out_of_scope') && (!anchored || topIntentCue(a, engine).score < settings.offTopicCue);
  if (asksForPerson(a.normalized) || (cued === 'human_request' && !has('chat_hours'))) return escalatePlan(row('human_request'), null, ctx, engine);
  const action = requestedAction(a.normalized) ?? (cued === 'account_action' && anchored && !/(?:^| )(?:what|when|why|how|do you|كيف|متي|ليش|هل|كم|وش|وانا|بينما)(?= |$)/.test(a.normalized) ? strongestAction(row('account_action'), a, lex) ?? 'other' : null);
  if (action && !unrelated) {
    const facts = row('account_action').actions[action] ?? null;
    const order = known.length === 1 && ids.length === 1 ? known[0] : null;
    const state = !order ? [] : action === 'cancel' ? [cancelLine(order, engine)] : [{ role: 'verdict', computed: { id: 'status_main', input: { orderId: order } }, refs: [order] }];
    const blocked = order && action === 'cancel' && engine.config.orders[order].status === 'completed';
    return escalatePlan(row('account_action'), blocked ? CANCEL_FACTS.completed : order && action === 'cancel' ? ['CAN-4a', 'CAN-4b', 'CAN-4c'] : facts, ctx, engine, state);
  }

  // 4. Tools on the sample orders.
  const money = has('claim') || has('money_word') || has('money_owed') || has('money_back') || has('refund') || has('entitled') || has('for_me') || has('what_get');
  const tool = has('compensation') || (money && has('delay')) || has('money_owed') ? 'check_compensation'
    : has('cancel') ? 'check_cancellation'
      : (has('driver') || has('plate') || has('identity') || has('driving_it')) && !has('track') && !has('delay') && !has('status') && !has('position') ? 'get_driver_info' : 'get_order_status';
  const procedural = tool === 'get_order_status' && (has('change') || has('complaint') || has('invoice') || has('postpone') || has('refund'));
  if (known.length > 1) return clarifyPlan('order_id', orderChoices(tool, engine).filter((c) => known.includes(c.orderId)), ctx, engine);
  if (known.length === 1 && !procedural) return toolPlan(tool, known[0], ctx, engine);
  if (!known.length && (has('sample_order') || asksWhereMine(a, has))) return clarifyPlan('order_id', orderChoices(tool, engine), ctx, engine);
  if (/(?:^| )\d{5,8}(?= |$)/.test(a.normalized) && (has('order') || has('track'))) return refusePlan('unknown_order', 'unknown_order', ['TRK-1a', 'TRK-1b'], ctx, engine);

  // 5. Retrieval, on the index of the question's language.
  const lang = detectLanguage(query, locale);
  const ranked = hybrid(engine.index[lang], text, lex);
  ctx.ranked = ranked.slice(0, 5).map((r) => r.ref);

  // 6. Unrelated topics, then details the policies do not contain.
  if (unrelated) return refusePlan('out_of_scope', 'out_of_scope', [], ctx, engine);
  const gap = firstMatch(config.gaps, a.concepts, lex);
  if (gap) return refusePlan(gap.reason, gap.message, gap.facts, ctx, engine, { gapId: gap.id });

  const specific = specificConcepts(a, lex).filter((c) => c !== 'out_of_scope');

  // 7. Short questions that name a topic but not which part of it.
  const clar = config.clarifications.map((c) => ({ c, score: Math.max(0, ...c.cues.map((cue) => {
    const wanted = cue.split(' ').filter((t) => !t.startsWith('!'));
    return specific.every((s) => wanted.includes(s) || c.allow?.includes(s)) && unknownWords(a) <= 1 ? cueScore(cue, a.concepts, lex) : 0;
  })) })).filter((x) => x.score > 0).sort((x, y) => y.score - x.score)[0]?.c;
  if (clar) return ask(clar.id);

  // 8. Every route is scored on three signals: its best cue, how well retrieval supports it and how close
  // the question is to its examples. Refusal and referral routes compete through their examples.
  const confOf = confidences(engine.index[lang], a, text);
  // Clarifications have no policy text behind them, so a short question gives them a small head start.
  const near = nearestExamples(engine.examples, text, lex, engine.skipExample ? query : undefined);
  const route = (key, cue, conf) => {
    const ex = near.get(key) ?? 0;
    return { key, id: key.split(':')[1], cue, support: Math.max(conf, ex), score: settings.cueWeight * cue + settings.textWeight * conf + settings.exampleWeight * ex + (key.startsWith('clarify:') && a.words.length <= 6 ? settings.shortBonus : 0) };
  };
  const routes = [
    ...config.intents.map((i) => route(`answer:${i.id}`, bestCue(i.cues, a.concepts, lex), confOf.get(i.id) ?? 0)),
    // A clarification competes only while the question is short. A longer one says which case it means.
    ...[...near.keys()].filter((k) => !k.startsWith('answer:') && (!k.startsWith('clarify:') || a.words.length <= 7)).map((k) => route(k, 0, 0)),
  ].filter((r) => r.score > 0).sort((x, y) => y.score - x.score || (x.key < y.key ? -1 : 1));
  const [best, rival] = routes;
  ctx.conf = best?.support ?? 0;
  const strange = strangeness(a, engine);
  if (!a.content.length && !specific.length) return refusePlan('unresolved', 'unresolved', [], ctx, engine);
  if (strange >= settings.strange && (best?.cue ?? 0) < settings.offTopicCue) return refusePlan('out_of_scope', 'out_of_scope', [], ctx, engine);
  if (!best || (best.cue < settings.strongCue && best.support < settings.floor)) {
    return specific.length && strange < 0.34
      ? refusePlan('unsupported_detail', 'not_found', [], ctx, engine)
      : refusePlan('out_of_scope', 'out_of_scope', [], ctx, engine);
  }
  const [kind] = best.key.split(':');
  if (kind === 'gap') { const g = config.gaps.find((x) => x.id === best.id); return refusePlan(g.reason, g.message, g.facts, ctx, engine, { gapId: g.id }); }
  if (kind === 'escalate') return escalatePlan(row(best.id), null, ctx, engine);
  if (kind === 'clarify') return ask(best.id);
  if (kind === 'refuse') return refusePlan(best.id, { private_data: 'private_input' }[best.id] ?? best.id, [], ctx, engine);
  if (rival?.key.startsWith('answer:') && best.cue < settings.strongCue && best.score - rival.score < settings.gap) {
    if (pending) return refusePlan('unresolved', 'unresolved', ['COM-7b'], ctx, engine);
    return clarifyPlan('generic', [best.id, rival.id].map((i) => intentChoice(i, engine)), ctx, engine);
  }
  return intentPlan(best.id, ctx, engine);
}

function topIntentCue(a, engine) {
  let score = 0;
  let ids = [];
  for (const intent of engine.config.intents) {
    const s = bestCue(intent.cues, a.concepts, engine.lex);
    if (s > score + 1e-9) { score = s; ids = [intent.id]; } else if (s > 0 && Math.abs(s - score) < 1e-9) ids.push(intent.id);
  }
  return { score, ids };
}

// Topics a question must touch for a general word such as "cancel" or "track" to be about this service.
const ANCHORS = ['tanker', 'water', 'order', 'driver', 'provider', 'deliver', 'account', 'refund', 'compensation', 'complaint', 'unload', 'hose', 'wallet', 'coupon', 'receipt', 'meter', 'accredit', 'inspect', 'contact', 'support', 'password', 'otp', 'invoice'];

const strongestAction = (row, a, lex) => Object.keys(row.actions).filter((c) => a.concepts.has(c)).sort((x, y) => lex.concepts[y].weight - lex.concepts[x].weight)[0];

const MINE = /(?:^| )(?:(?:my|the) (?:tanker|truck|order|water|delivery|driver|lorry)|طلبي|وايتي|طلبيتي|صهريجي|الوايت حقي)(?= |$)/;
const WHERE_NOW = /(?:(?:^| )check on (?:my|the) |^(?:is|has|where|wheres|how far|how close|when will|when is|any)(?= ).*(?: (?:close|near|nearly|here|yet|coming|left|on the way|on its way|arriving|arrive|now|got to|news|update|away))(?= |$)|(?:^| )(?:وين|وينه|وصل لوين|وين صار|متي (?:يوصل|يجي|توصل|تصل|يصل|تجي)|شيك|شيكوا|لوين|قرب|قريب|جاي|للحين)(?= |$))/;
// "Where is my tanker?" asks about one order. "Where can I track my order?" asks how tracking works.
function asksWhereMine(a, has) {
  if (['delay', 'notarrived', 'complaint', 'map', 'fault', 'cancel', 'refund', 'how', 'invoice'].some(has)) return false;
  if (a.words.length > 9) return false;
  return has('where_mine') || (MINE.test(a.normalized) && WHERE_NOW.test(a.normalized) && !/(?:^| )(?:can i|do i|i pay|متي توصلون|اتابع|اتتبع|اشوف|نتابع|اقدر)(?= |$)/.test(a.normalized));
}

const ORDINALS = { الاول: 1, الاولي: 1, اول: 1, الثاني: 2, الثانيه: 2, ثاني: 2, الثالث: 3, الثالثه: 3, first: 1, second: 2, third: 3, one: 1, two: 2, three: 3 };
const REPLY_FILLER = /^(?:the|a|an|one|option|number|no|it|its|is|i|mean|meant|about|for|my|please|pls|yes|اقصد|قصدي|اعني|الخيار|خيار|رقم|حق|حقت|عن|ابي|ابغي|اريد|نعم|ايه|طلب|الطلب|order)$/;

// A reply names one of the choices and little else. A longer message is a new question.
function resolvePending(pending, ids, ctx, engine) {
  const { a } = ctx;
  const words = a.words.filter((w) => !REPLY_FILLER.test(w));
  const { choices } = pending;
  let pick = choices.find((c) => Object.values(c.labels).some((l) => normalize(l) === a.normalized)) ?? null;
  const n = a.words.length <= 4 && words.length <= 1 ? Number(words[0] ?? a.words.at(-1)) || ORDINALS[words[0] ?? a.words.at(-1)] : 0;
  if (!pick && n) pick = choices[n - 1] ?? null;
  if (!pick && ids.length === 1 && words.length <= 1) pick = choices.find((c) => c.orderId === ids[0]) ?? null;
  if (!pick && choices[0].intent && !ids.length) {
    const def = engine.config.clarifications.find((c) => c.id === pending.id);
    const matches = choices.filter((c) => (def?.choices.find((d) => d.intent === c.intent)?.hints ?? []).some((h) => a.concepts.has(h)));
    if (matches.length === 1 && words.length <= 4) [pick] = matches;
  }
  if (!pick) return null;
  if (pick.orderId) return toolPlan(pick.tool, pick.orderId, ctx, engine);
  return intentPlan(pick.intent, { ...ctx, ranked: [], conf: 0 }, engine);
}

// context.pending is the clarification from the previous turn. It is used once and never stored here.
export function answer(query, locale, context, engine) {
  const lang = detectLanguage(query, locale);
  const decided = plan(query, lang, context, engine);
  // An email or IBAN is hidden on the page, and the reply says so.
  if (hasContact(query) && !decided.specs.some((s) => ['hidden_numbers', 'private_input'].includes(s.messageId))) decided.specs = [...decided.specs, { role: 'referral', messageId: 'hidden_numbers' }];
  const result = render(decided, lang, engine);
  // The only form of the question that may be shown. It is empty when the question held private details.
  result.echo = result.limitId === 'private_input' ? '' : safeEcho(query);
  result.pending = result.kind === 'clarify'
    ? { id: result.clarification.id, choices: result.clarification.choices.map(({ intent, orderId, tool, labels }) => ({ intent, orderId, tool, labels })) }
    : null;
  return result;
}

// Shows the same facts in the other language.
export function relocalize(result, locale, engine) {
  return { ...render(result.plan, locale, engine), pending: result.pending, echo: result.echo };
}

// Ranked refs before routing, for the retrieval comparison.
export function retrieve(query, locale, engine) {
  const lang = detectLanguage(query, locale);
  const index = engine.index[lang];
  const refs = (rows) => rows.slice(0, 5).map((r) => r.ref);
  const text = engine.correct(query);
  return { bm25: refs(bm25(index, text, engine.lex)), vectors: refs(vectors(index, text)), hybrid: refs(hybrid(index, text, engine.lex)) };
}
