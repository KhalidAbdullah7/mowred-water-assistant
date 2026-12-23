"""Check the content files and compile them for the browser.

    python scripts/build.py           write docs/data/*.json and eval/catalog.md
    python scripts/build.py --check   fail if the committed output is out of date

Policy text holds {rule_id} placeholders. Their values come only from content/rulebook.json,
so a number cannot differ between two policies.
"""
import argparse
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
SNAPSHOT = "2026-12-22"
LANGS = ("ar", "en")
ROLES = {"s": "summary", "p": "step", "c": "condition", "n": "next"}
MAX_REFS = 4
PLACEHOLDER = re.compile(r"\{(\w+)\}")
DIGIT = re.compile(r"[0-9٠-٩]")
# Number words are allowed only where they count things named in the same sentence.
NUMBER_WORD = {
    "ar": re.compile(r"(?<![\u0621-\u064A])(?:ثلاث|ثلاثة|أربع|أربعة|خمس|خمسة|ست|ستة|سبع|سبعة|ثمان|ثماني|ثمانية|تسع|تسعة|عشر|عشرة|عشرين|ثلاثين|ساعتان|ساعتين|يومان|يومين|شهران|شهرين|أسبوعان|أسبوعين)(?![\u0621-\u064A])"),
    "en": re.compile(r"\b(?:three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|hundred)\b", re.I),
}
COUNT_PHRASES = {
    "ar": ("ثلاثة أنواع", "ثلاث سعات", "ثلاثة طلبات"),
    "en": ("three types", "three sizes", "three kinds", "three sample orders", "three tanker sizes", "three water types"),
}


class ContentError(Exception):
    pass


def load(name):
    return json.loads((CONTENT / name).read_text(encoding="utf-8"))


def fill(text, rules, lang, where, errors):
    def value(match):
        rule = rules.get(match.group(1))
        if rule is None:
            errors.append(f"{where}: unknown rule {{{match.group(1)}}}")
            return match.group(0)
        return rule[lang]
    return PLACEHOLDER.sub(value, text)


def check_raw(text, lang, where, errors):
    """Policy text may not type a figure by hand."""
    bare = PLACEHOLDER.sub("", text)
    if DIGIT.search(bare):
        errors.append(f"{where}: digit outside the rulebook: {text}")
    for phrase in COUNT_PHRASES[lang]:
        bare = re.sub(re.escape(phrase), "", bare, flags=re.I)
    found = NUMBER_WORD[lang].search(bare)
    if found:
        errors.append(f"{where}: number word '{found.group(0)}' outside the rulebook: {text}")


def compile_policies(rules, intent_of, version, errors):
    policies, passages = [], []
    for path in sorted((CONTENT / "policies").glob("*.json")):
        doc = json.loads(path.read_text(encoding="utf-8"))
        clauses = []
        for clause in doc["clauses"]:
            ref = f"{doc['id']}-{clause['n']}"
            if ref not in intent_of:
                errors.append(f"{ref}: no topic covers this clause")
            variants = {}
            for i, lang in enumerate(LANGS):
                facts = []
                for letter, role, *texts in clause["facts"]:
                    where = f"{ref}{letter} ({lang})"
                    if role not in ROLES or len(texts) != 2 or not texts[i].strip():
                        errors.append(f"{where}: bad role or missing text")
                        continue
                    if set(PLACEHOLDER.findall(texts[0])) != set(PLACEHOLDER.findall(texts[1])):
                        errors.append(f"{where}: the two languages use different rules")
                    check_raw(texts[i], lang, where, errors)
                    facts.append({"id": f"{ref}{letter}", "role": ROLES[role], "text": fill(texts[i], rules, lang, where, errors)})
                if not clause["title"].get(lang) or not clause["aliases"].get(lang):
                    errors.append(f"{ref}: missing {lang} title or aliases")
                variants[lang] = {"title": clause["title"][lang], "aliases": clause["aliases"][lang], "facts": facts}
            if len({f["id"] for f in variants["ar"]["facts"]}) != len(clause["facts"]):
                errors.append(f"{ref}: duplicate fact letters")
            clauses.append(ref)
            passages.append({
                "ref": ref, "policy": doc["id"], "n": clause["n"], "domain": clause.get("domain", doc["domain"]),
                "topic": clause["topic"], "intent": intent_of.get(ref), "status": "active",
                "validFrom": version["validFrom"], "validTo": None, "variants": variants,
            })
        policies.append({"id": doc["id"], "domain": doc["domain"], "title": doc["title"], "intro": doc["intro"], "clauses": clauses})
    return policies, passages


def check_routes(routes, lexicon, messages, facts, errors):
    concepts = lexicon["concepts"]

    def cue_ok(cue, where):
        for token in cue.split():
            if token.lstrip("!") not in concepts:
                errors.append(f"{where}: unknown concept '{token}'")

    def facts_ok(tokens, where):
        refs = []
        for token in tokens:
            fact, _, role = token.partition(":")
            if fact not in facts:
                errors.append(f"{where}: unknown fact {fact}")
                continue
            if role and role not in ROLES:
                errors.append(f"{where}: unknown role in {token}")
            refs.append(facts[fact])
        if len(set(refs)) > MAX_REFS:
            errors.append(f"{where}: more than {MAX_REFS} clauses")
        if len(tokens) != len(set(t.split(":")[0] for t in tokens)):
            errors.append(f"{where}: repeated fact")

    ids = {i["id"] for i in routes["intents"]}
    for intent in routes["intents"]:
        if "notice" in intent and intent["notice"] not in messages["messages"]:
            errors.append(f"{intent['id']}: unknown notice {intent['notice']}")
        for cue in intent["cues"]:
            cue_ok(cue, intent["id"])
        facts_ok(intent["facts"], intent["id"])
    for group in ("escalations", "gaps"):
        for row in routes[group]:
            for cue in row["cues"]:
                cue_ok(cue, row["id"])
            facts_ok(row["facts"], row["id"])
            for kind, tokens in row.get("kinds", {}).items():
                facts_ok(tokens, f"{row['id']}/{kind}")
            for action, tokens in row.get("actions", {}).items():
                cue_ok(action, row["id"])
                facts_ok(tokens, f"{row['id']}/{action}")
            if row["message"] not in messages["messages"]:
                errors.append(f"{row['id']}: missing message {row['message']}")
    for row in routes["clarifications"]:
        for cue in row["cues"] + row["allow"]:
            cue_ok(cue, row["id"])
        if f"clarify_{row['id']}" not in messages["messages"]:
            errors.append(f"clarification {row['id']}: missing question")
        for choice in row["choices"]:
            if choice["intent"] not in ids:
                errors.append(f"clarification {row['id']}: unknown topic {choice['intent']}")
            for hint in choice["hints"]:
                cue_ok(hint, row["id"])
    for group in ("messages", "computed"):
        for key, text in messages[group].items():
            if not all(text.get(lang) for lang in LANGS):
                errors.append(f"{group}.{key}: missing a language")


def build():
    errors = []
    rulebook, routes, lexicon = load("rulebook.json"), load("intents.json"), load("lexicon.json")
    messages, orders, settings = load("messages.json"), load("orders.json"), load("settings.json")
    rules = rulebook["rules"]
    for rid, rule in rules.items():
        if not all(rule.get(lang) and rule["label"].get(lang) for lang in LANGS):
            errors.append(f"rule {rid}: missing a language")

    intent_of = {}
    for intent in routes["intents"]:
        for ref in intent["covers"]:
            if ref in intent_of:
                errors.append(f"{ref}: covered by two topics")
            intent_of[ref] = intent["id"]

    policies, passages = compile_policies(rules, intent_of, rulebook, errors)
    facts = {f["id"]: p["ref"] for p in passages for f in p["variants"]["ar"]["facts"]}
    for ref in intent_of:
        if ref not in {p["ref"] for p in passages}:
            errors.append(f"{ref}: covered by {intent_of[ref]} but does not exist")
    check_routes(routes, lexicon, messages, facts, errors)

    examples, groups = load_examples(routes, errors), load_thesaurus(errors)

    used = set(PLACEHOLDER.findall("".join(p.read_text(encoding="utf-8") for p in (CONTENT / "policies").glob("*.json"))))
    unused = sorted(set(rules) - used)
    if unused:
        errors.append(f"rules never used in a policy: {', '.join(unused)}")

    # Retired policy versions exist for tests only.
    published = json.dumps(passages, ensure_ascii=False)
    for old in load("expired.json")["passages"]:
        if not old.get("validTo") or old["validTo"] > rulebook["validFrom"]:
            errors.append(f"{old['ref']}: retired version overlaps the current one")
        if old["factId"] in published or any(old[lang] in published for lang in LANGS):
            errors.append(f"{old['ref']}: retired text is published")

    if errors:
        raise ContentError("\n".join(errors))

    kb = {"schemaVersion": 1, "version": rulebook["version"], "validFrom": rulebook["validFrom"], "policies": policies,
          "passages": passages, "rulebook": {"rules": rules, "note": rulebook["note"]}}
    config = {
        "snapshotDate": SNAPSHOT, "settings": settings, "orders": orders["orders"],
        "intents": [{"id": i["id"], "domain": i["domain"], "title": i["title"], "anchor": i["covers"][0], "covers": i["covers"],
                     "cues": i["cues"], "facts": i["facts"], **({"notice": i["notice"]} if "notice" in i else {})} for i in routes["intents"]],
        "gaps": routes["gaps"], "escalations": routes["escalations"], "clarifications": routes["clarifications"],
        "lexicon": {**{k: lexicon[k] for k in ("concepts", "stop", "generic", "real_words")}, "groups": groups},
        "examples": examples, "messages": messages["messages"], "computed": messages["computed"], "labels": messages["labels"],
    }
    return {ROOT / "docs/data/kb.json": dump(kb), ROOT / "docs/data/config.json": dump(config), ROOT / "eval/catalog.md": catalog(kb, config)}


def load_thesaurus(errors):
    """Groups of words that mean nearly the same thing in questions to this service."""
    groups = {}
    for line in (CONTENT / "thesaurus.txt").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        name, _, words = line.partition(":")
        if name in groups:
            errors.append(f"thesaurus: repeated group {name}")
        groups[name] = sorted(set(words.split()))
    return groups


def load_examples(routes, errors):
    """Example questions by route. Only answer, gap, refuse and escalate routes are compared at run time."""
    known = {f"answer:{i['id']}" for i in routes["intents"]} | {f"gap:{g['id']}" for g in routes["gaps"]}
    known |= {f"escalate:{e['id']}" for e in routes["escalations"]} | {f"clarify:{c['id']}" for c in routes["clarifications"]}
    known |= {"clarify:order_id"} | {f"refuse:{r}" for r in ("out_of_scope", "unsafe", "private_data", "unknown_order")}
    out, seen = [], set()
    for line in (CONTENT / "examples.tsv").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        route, _, questions = line.partition("\t")
        if route not in known:
            errors.append(f"examples: unknown route {route}")
        for question in (q.strip() for q in questions.split(" | ")):
            if question in seen:
                errors.append(f"examples: repeated question: {question}")
            seen.add(question)
            out.append([route, question])
    for intent in routes["intents"]:
        if f"answer:{intent['id']}" not in {r for r, _ in out}:
            errors.append(f"examples: none for {intent['id']}")
    return out


def dump(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n"


def catalog(kb, config):
    """Everything a test author needs to name in a test row."""
    out = ["# Answer catalogue", "", "Generated by `python scripts/build.py`. Use these ids in test rows. See [rubric.md](rubric.md) for the row format.", ""]
    out += ["## Sample orders", ""]
    for o in config["orders"].values():
        out.append(f"- `{o['id']}`: {o['status']}, {o['waterType']} {o['size']}, delay {o['delayHours']} h, cause {o['delayCause']}, received {str(o['received']).lower()}, driver {o['driver']['code']}")
    out += ["", "Tools: `get_order_status`, `get_driver_info`, `check_compensation`, `check_cancellation`. Each takes one `orderId`.", "",
            "Computed line ids: " + ", ".join(f"`{c}`" for c in config["computed"]) + ".", ""]
    out += ["## Refusal reasons", "", "`out_of_scope`, `unsupported_detail`, `private_data`, `unsafe`, `unknown_order`, `unresolved`", "",
            "Limit ids for refusals (`requiredLimits`): `out_of_scope`, `not_found`, `private_input`, `unsafe`, `unknown_order`, `unresolved`, and:", ""]
    out += [f"- `{g['message']}` ({g['reason']}): {config['messages'][g['message']]['en']}" for g in config["gaps"]]
    out += ["", "## Escalation reasons", ""]
    out += [f"- `{e['id']}`, limit id `{e['message']}`: {config['messages'][e['message']]['en']}" for e in config["escalations"]]
    out += ["", "## Clarifications", "", "- `order_id`: choices are the sample orders"]
    out += [f"- `{c['id']}`: " + ", ".join(f"`{x['intent']}`" for x in c["choices"]) for c in config["clarifications"]]
    out += ["- `generic`: two close topics", "", "## Topics", "", "|Topic|Domain|Clauses|English title|", "|---|---|---|---|"]
    out += [f"|`{i['id']}`|{i['domain']}|{', '.join(i['covers'])}|{i['title']['en']}|" for i in config["intents"]]
    out += ["", "## Facts", ""]
    by_ref = {p["ref"]: p for p in kb["passages"]}
    for policy in kb["policies"]:
        out += [f"### {policy['id']} {policy['title']['en']} / {policy['title']['ar']}", ""]
        for ref in policy["clauses"]:
            p = by_ref[ref]
            out += [f"**{ref} {p['variants']['en']['title']} / {p['variants']['ar']['title']}** (domain `{p['domain']}`, topic `{p['intent']}`)", ""]
            for ar, en in zip(p["variants"]["ar"]["facts"], p["variants"]["en"]["facts"]):
                out += [f"- `{en['id']}` {en['text']}  ", f"  {ar['text']}"]
            out.append("")
    return "\n".join(out).rstrip() + "\n"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    try:
        files = build()
    except ContentError as error:
        print(f"Content errors:\n{error}", file=sys.stderr)
        return 1
    stale = []
    for path, text in files.items():
        if args.check:
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                stale.append(path.relative_to(ROOT).as_posix())
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8", newline="\n")
    if stale:
        print("Out of date: " + ", ".join(stale), file=sys.stderr)
        return 1
    print(f"{'Checked' if args.check else 'Built'} {len(files)} files")
    return 0


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    sys.exit(main())
