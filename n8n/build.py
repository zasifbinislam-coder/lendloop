# Writes the three workflow JSON files. Secrets are NOT here: they live in n8n credentials.
import json, pathlib

HERE = pathlib.Path(__file__).parent

def node(name, kind, version, x, params, y=0, **extra):
    return {"id": name.lower().replace(" ", "-").replace("?", ""), "name": name, "type": f"n8n-nodes-base.{kind}",
            "typeVersion": version, "position": [x, y], "parameters": params, **extra}

def code(name, x, js, y=0, **extra):
    return node(name, "code", 2, x, {"jsCode": js.strip()}, y, **extra)

def hmac(name, x, credential, out="signature", y=0):
    label = {"lendloopWebhook": "LendLoop webhook secret", "lendloopCallback": "LendLoop callback secret"}[credential]
    return node(name, "crypto", 2, x, {"action": "hmac", "type": "SHA256", "binaryData": False, "value": "={{ $json.message }}",
                "dataPropertyName": out, "encoding": "hex"}, y, credentials={"crypto": {"id": credential, "name": label}})

def if_true(name, x, expression, y=0):
    return node(name, "if", 2.2, x, {"conditions": {"options": {"version": 2, "caseSensitive": True, "leftValue": "", "typeValidation": "strict"},
                "combinator": "and", "conditions": [{"id": "c1", "leftValue": expression, "rightValue": "",
                "operator": {"type": "boolean", "operation": "true", "singleValue": True}}]}, "options": {}}, y)

def respond(name, x, status, body, y=0):
    return node(name, "respondToWebhook", 1.1, x, {"respondWith": "json", "responseBody": body, "options": {"responseCode": status}}, y)

def write(filename, workflow_id, name, nodes, links):
    connections = {}
    for source, output, target in links:
        outputs = connections.setdefault(source, {"main": []})["main"]
        while len(outputs) <= output:
            outputs.append([])
        outputs[output].append({"node": target, "type": "main", "index": 0})
    data = {"id": workflow_id, "name": name, "nodes": nodes, "connections": connections, "active": False, "settings": {"executionOrder": "v1"}}
    (HERE / filename).write_text(json.dumps(data, indent=2) + "\n")

RETRY = {"retryOnFail": True, "maxTries": 3, "waitBetweenTries": 5000}

# 1. Request notification: verify signature, drop duplicates, send, answer.
write("request-notification.json", "lendloopNotify", "LendLoop - request notification", [
    node("Webhook", "webhook", 2, 0, {"httpMethod": "POST", "path": "lendloop-request", "responseMode": "responseNode",
         "options": {"rawBody": True}}, webhookId="6f1c2a9e-9a53-4d0c-9d0e-1e2b7c7f4a11"),
    code("Read raw body", 220, """
const raw = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8');
const headers = $input.first().json.headers;
return [{ json: {
  raw,
  timestamp: headers['x-lendloop-timestamp'] || '',
  given: headers['x-lendloop-signature'] || '',
  message: `${headers['x-lendloop-timestamp']}.${raw}`,
} }];
"""),
    hmac("Compute HMAC", 440, "lendloopWebhook", "expected"),
    code("Check signature", 660, """
const { raw, timestamp, given, expected } = $input.first().json;
const crypto = require('crypto');
const a = Buffer.from(expected);
const b = Buffer.from(String(given));
const fresh = Math.abs(Date.now() - Number(timestamp)) < 5 * 60 * 1000;
const valid = fresh && a.length === b.length && crypto.timingSafeEqual(a, b);
if (!valid) return [{ json: { valid, duplicate: false } }];
const event = JSON.parse(raw);
// Static data persists only for published (active) executions.
const seen = $getWorkflowStaticData('global').seen || {};
return [{ json: { valid, duplicate: Boolean(seen[event.eventId]), ...event } }];
"""),
    if_true("Signature ok?", 880, "={{ $json.valid }}"),
    if_true("Already sent?", 1100, "={{ $json.duplicate }}", -100),
    respond("Reply duplicate", 1320, 200, '={{ JSON.stringify({ ok: true, duplicate: true }) }}', -200),
    code("Send notification (mock)", 1320, """
// Replace with an Email, Slack or Discord node. Logged mock, as the brief allows.
const e = $input.first().json;
console.log(`[LendLoop] ${e.type}: tell ${e.recipient.email} about "${e.toolName}" (${e.startDate} to ${e.endDate})`);
return [{ json: e }];
""", 0, **RETRY),
    code("Remember event", 1540, """
const data = $getWorkflowStaticData('global');
data.seen = data.seen || {};
data.seen[$input.first().json.eventId] = Date.now();
for (const [key, at] of Object.entries(data.seen)) if (Date.now() - at > 30 * 86400000) delete data.seen[key];
return $input.all();
"""),
    respond("Reply ok", 1760, 200, '={{ JSON.stringify({ ok: true }) }}'),
    respond("Reply unauthorized", 1100, 401, '={{ JSON.stringify({ ok: false }) }}', 200),
], [
    ("Webhook", 0, "Read raw body"), ("Read raw body", 0, "Compute HMAC"), ("Compute HMAC", 0, "Check signature"),
    ("Check signature", 0, "Signature ok?"), ("Signature ok?", 0, "Already sent?"), ("Signature ok?", 1, "Reply unauthorized"),
    ("Already sent?", 0, "Reply duplicate"), ("Already sent?", 1, "Send notification (mock)"),
    ("Send notification (mock)", 0, "Remember event"), ("Remember event", 0, "Reply ok"),
])

# 2. Daily overdue reminders: signed GET, send, signed write-back (also for failures).
header = lambda n, v: {"name": n, "value": v}
result = lambda status: f"""
return $('Split loans').all().length === 0 ? [] : $input.all().map((item, i) => {{
  const loan = $('Split loans').itemMatching(i).json;
  const payload = JSON.stringify({{ requestId: loan.requestId, date: loan.date, status: '{status}' }});
  const timestamp = String(Date.now());
  return {{ json: {{ payload, timestamp, message: `${{timestamp}}.${{payload}}` }}, pairedItem: i }};
}});
"""
write("overdue-reminders.json", "lendloopOverdue", "LendLoop - overdue reminders", [
    node("Daily 09:00", "scheduleTrigger", 1.2, 0, {"rule": {"interval": [{"field": "cronExpression", "expression": "0 9 * * *"}]}}),
    node("Run now", "manualTrigger", 1, 0, {}, 200),
    code("Config and sign GET", 220, """
// Your Convex HTTP URL ends in .convex.site
const site = 'https://YOUR-DEPLOYMENT.convex.site';
const timestamp = String(Date.now());
return [{ json: { site, timestamp, message: `${timestamp}.` } }];
"""),
    hmac("Sign GET", 440, "lendloopCallback"),
    node("Fetch overdue", "httpRequest", 4.2, 660, {"url": "={{ $json.site }}/overdue", "sendHeaders": True, "headerParameters": {"parameters": [
         header("x-lendloop-timestamp", "={{ $json.timestamp }}"), header("x-lendloop-signature", "={{ $json.signature }}")]}, "options": {}}, **RETRY),
    code("Split loans", 880, "return $input.first().json.loans.map((loan) => ({ json: loan }));"),
    code("Send reminder (mock)", 1100, """
// Replace with an Email, Slack or Discord node. Throwing here takes the error branch.
return $input.all().map((item, i) => {
  const r = item.json;
  console.log(`[LendLoop] reminder: ${r.recipient.email}, "${r.toolName}" was due ${r.endDate}`);
  return { json: r, pairedItem: i };
});
""", 0, onError="continueErrorOutput", **RETRY),
    code("Result sent", 1320, result("sent"), -100),
    code("Result failed", 1320, result("failed"), 100),
    hmac("Sign result", 1540, "lendloopCallback"),
    node("Write back", "httpRequest", 4.2, 1760, {"method": "POST", "url": "={{ $('Config and sign GET').first().json.site }}/reminders",
         "sendHeaders": True, "headerParameters": {"parameters": [
         header("x-lendloop-timestamp", "={{ $json.timestamp }}"), header("x-lendloop-signature", "={{ $json.signature }}")]},
         "sendBody": True, "contentType": "raw", "rawContentType": "application/json", "body": "={{ $json.payload }}", "options": {}}, **RETRY),
], [
    ("Daily 09:00", 0, "Config and sign GET"), ("Run now", 0, "Config and sign GET"), ("Config and sign GET", 0, "Sign GET"), ("Sign GET", 0, "Fetch overdue"),
    ("Fetch overdue", 0, "Split loans"), ("Split loans", 0, "Send reminder (mock)"),
    ("Send reminder (mock)", 0, "Result sent"), ("Send reminder (mock)", 1, "Result failed"),
    ("Result sent", 0, "Sign result"), ("Result failed", 0, "Sign result"), ("Sign result", 0, "Write back"),
])

# 3. Error workflow: choose it in the other two under Settings > Error workflow.
write("error-alert.json", "lendloopErrors", "LendLoop - error alert", [
    node("Error Trigger", "errorTrigger", 1, 0, {}),
    code("Alert (mock)", 220, """
// Replace with an Email or Slack node so failures reach a person.
const e = $input.first().json;
const message = `[LendLoop] workflow "${e.workflow?.name}" failed at "${e.execution?.lastNodeExecuted}": ${e.execution?.error?.message ?? e.trigger?.error?.message}`;
console.error(message);
return [{ json: { message, url: e.execution?.url } }];
"""),
], [("Error Trigger", 0, "Alert (mock)")])
