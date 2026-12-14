// Prints uncaught page errors for N seconds while reloading the page.
const l = await (await fetch(`http://127.0.0.1:${process.env.CDP || 9333}/json`)).json();
const ws = new WebSocket(l.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === "Runtime.exceptionThrown") console.log("EXC", d.params.exceptionDetails.exception?.description?.slice(0, 400) || d.params.exceptionDetails.text); if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") console.log("ERR", JSON.stringify(d.params.args.map((a) => a.value || a.description)).slice(0, 400)); };
ws.send(JSON.stringify({ id: 1, method: "Runtime.enable" })); ws.send(JSON.stringify({ id: 2, method: "Page.reload" }));
setTimeout(() => { console.log("done"); process.exit(0); }, Number(process.argv[2] || 10) * 1000);
