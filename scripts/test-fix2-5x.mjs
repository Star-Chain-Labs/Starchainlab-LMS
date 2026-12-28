import { spawn } from 'node:child_process';
import path from 'node:path';

const PYTHON_EXE = path.resolve('.venv-voice/Scripts/python.exe');

const pySuite = `
import json, sys
sys.path.insert(0, 'server')
from voice_service import LocalHinglishLLM

llm = LocalHinglishLLM()
sp = llm.build_system_prompt({'name': 'Vishal'}, {}, [])

all_ok = True
report = []

for run in range(1, 6):
    # 1. "Pricing batao", no price set -> explains dependency, asks requirement, then offers senior
    llm.catalog_items = []
    llm.can_live_merge = False
    r1 = llm.reply("Pricing batao", [], {'name': 'Vishal'}, sp)
    r2 = llm.reply("E-commerce website with payment gateway", [{'role': 'assistant', 'content': r1['text']}], {'name': 'Vishal'}, sp)
    r3 = llm.reply("5 users, 1 month", [{'role': 'assistant', 'content': r2['text']}], {'name': 'Vishal'}, sp)
    p1 = ("कॉम्प्लेक्सिटी" in r1['text'] and r1['action'] == "COLLECT_PRICING_DETAILS"
          and r2['action'] == "COLLECT_PRICING_USERS" and r3['action'] == "OFFER_TRANSFER")

    # 2. "Senior se baat karao", can_live_merge=True -> real bridge attempt
    llm.can_live_merge = True
    r_br = llm.reply("Senior se baat karao", [], {'name': 'Vishal'}, sp)
    p2 = (r_br['action'] == "START_TRANSFER" and "कोशिश" in r_br['text'])

    # 3. Same, no live merge / no answer -> honest callback (never says "connect kar raha hoon" or "vyast hain")
    llm.can_live_merge = False
    r_nb = llm.reply("Senior se baat karao", [], {'name': 'Vishal'}, sp)
    p3 = (r_nb['action'] == "SEND_HANDOFF" and "कनेक्ट कर रहा" not in r_nb['text'] and "व्यस्त" not in r_nb['text'])

    # 4a. "Senior ka number do" (shareable_number set)
    llm.shareable_number = "9369990604"
    llm.shareable_hours_start = "00:00"
    llm.shareable_hours_end = "23:59"
    r_ns = llm.reply("Senior ka number do", [], {'name': 'Vishal'}, sp)
    p4a = (r_ns['action'] == "SEND_SENIOR_NUMBER" and "936, 999, 0604" in r_ns['text'])

    # 4b. "Senior ka number do" (shareable_number NOT set)
    llm.shareable_number = ""
    r_nn = llm.reply("Senior ka number do", [], {'name': 'Vishal'}, sp)
    p4b = (r_nn['action'] == "SEND_HANDOFF" and "परमिशन मेरे पास नहीं है" in r_nn['text'])

    # 5. Topic changes mid-pitch -> answers new question
    r_tc = llm.reply("Screen share karke dikhao", [{'role': 'assistant', 'content': 'ई-कॉमर्स वेबसाइट में पेमेंट गेटवे मिलता है।'}], {'name': 'Vishal'}, sp)
    p5 = ("स्क्रीन शेयर नहीं हो सकता" in r_tc['text'])

    # 6. Tool fails / no verified demo link -> no claim of success
    r_tf = llm.reply("Demo link bhejo", [], {'name': 'Vishal'}, sp, has_verified_link=False)
    p6 = ("अभी मेरे पास लिंक नहीं है" in r_tf['text'] and "भेज दिया" not in r_tf['text'])

    run_ok = all([p1, p2, p3, p4a, p4b, p5, p6])
    if not run_ok:
        all_ok = False
    report.append({
        "run": run, "pass": run_ok,
        "pricing": [r1['text'], r2['text'], r3['text']],
        "bridge": r_br['text'], "no_bridge": r_nb['text'],
        "num_set": r_ns['text'], "num_unset": r_nn['text'],
        "topic_change": r_tc['text'], "tool_fail": r_tf['text'],
    })

print(json.dumps({"all_ok": all_ok, "runs": report}, ensure_ascii=False))
`;

async function main() {
  const p = spawn(PYTHON_EXE, ['-c', pySuite]);
  let out = '', err = '';
  p.stdout.on('data', d => (out += d));
  p.stderr.on('data', d => (err += d));
  const code = await new Promise(res => p.on('close', res));
  if (code !== 0) {
    console.error(err);
    process.exit(1);
  }
  const parsed = JSON.parse(out.trim());
  console.log(`Fix 2 (5x per-case suite): all_ok=${parsed.all_ok}, total_runs=${parsed.runs.length}`);
  console.log('Sample Run 1:', JSON.stringify(parsed.runs[0], null, 2));
  if (!parsed.all_ok) process.exit(1);
}

main();
