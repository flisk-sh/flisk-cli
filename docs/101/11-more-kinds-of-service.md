# Lab 11: More kinds of service

**Goal:** add a background worker, an MCP tools server, and an AI agent to the same stack, start them, and get an answer from each.
**Time:** 15 minutes. **Previous:** [Lab 10](10-change-a-service-json.md). **Next:** [Lab 12](12-work-with-an-ai-agent.md).

## Steps

1. Add a worker for background jobs:

   ```bash
   flisk resource jobs-worker --type worker --stack shop --yes
   ```

2. Add an MCP server, which gives coding agents tools they can call:

   ```bash
   flisk resource orders-mcp --type mcp --stack shop --yes
   ```

3. Add an AI agent:

   ```bash
   flisk resource helper-bot --type agent --stack shop --yes
   ```

4. See everything, with ports:

   ```bash
   flisk resources --ports
   ```

5. Look at the agent's definition:

   ```bash
   cat services/shop/helper-bot/service.json
   ```

6. Start the stack with the three new services in it. If it already runs, this replaces it:

   ```bash
   flisk up shop --force
   ```

   Wait until everything is green in the Tilt dashboard. Then open a second terminal in `my-shop` for the next steps.

7. See the worker do its first job:

   ```bash
   flisk logs --service jobs-worker --tail 20
   ```

8. Ask the MCP server if it is well:

   ```bash
   curl http://api.my-shop.localhost/api/orders-mcp/health
   ```

9. Say hello to the agent:

   ```bash
   curl -X POST http://api.my-shop.localhost/api/helper-bot/turn \
     -H "x-session-id: me" -H "content-type: application/json" \
     -d '{"input": "hello"}'
   ```

   Run it a second time. The agent counts your turns, because it remembers the conversation called `me`.

## You should see

```text
Found 5 resources:

helper-bot
  Stack: shop
  Port: ...
jobs-worker
  Stack: shop
  Port: ...
orders-api
  ...
```

All five are in the `shop` stack, listed by name. Flisk picks each service's port when you add it, so your numbers can differ from anyone else's. Starter ports are `4000` and up for APIs, MCP servers, and agents, `3000` for websites, and `6000` for workers.

The agent's `service.json` ends with:

```json
"agent": { "runtime": "custom", "durability": "files" }
```

The worker's log shows its one demo job:

```text
🚀 jobs-worker worker started
[Worker] Fetched 1 jobs
[Worker] Processing job: demo-1 type: demo
[Worker] Job completed: demo-1
```

The MCP server and the agent answer:

```json
{"status":"ok","service":"orders-mcp"}
{"sessionId":"me","reply":"received hello (turn 1)","turns":1}
```

If Flisk had to move to another port, add it to both addresses, as in Lab 6.

## What just happened

Each type gets a different starter:

| Type | What you get |
| --- | --- |
| `backend` | An HTTP API with health checks. |
| `frontend` | A website, wired to your API. |
| `worker` | A background process for jobs. It has no address: visitors cannot open it. The starter hands itself one demo job, until you connect a queue. |
| `mcp` | A server of tools that agents such as Claude Code, Codex, and Cursor can call. |
| `agent` | A server that keeps conversation state, so a restart does not lose it. It calls no AI model until you add your own in `src/index.ts`, so it needs no key yet. |

An `agent` resource also gets saved checkpoints that survive `flisk down`, session routing by an `x-session-id` header, a `/health` check, and a `/ready` check. The [AI agents guide](../agents/ai-agents.md) covers all of it.

## Ask your AI agent instead

```text
Use Flisk to add a worker called jobs-worker, an MCP tools server called orders-mcp, and an AI agent called helper-bot to the shop stack. Then list all resources with their ports.
```

## Checkpoint

- [ ] `flisk resources` shows five resources.
- [ ] The worker finished its demo job, and the MCP server and the agent answered you.
- [ ] You can say what an `mcp` resource is for.

## Stuck?

- **Two services share a port:** open each `service.json` and give them different ports, then run `flisk config verify`.
- **Other languages for a backend:** `--language python`, `go`, `rust`, `node`, `rattle`, `java` or `blood`.
- **The agent says `input_required`:** the text goes in a field called `input`, as in step 9.
- **Know the tool, not the flag?** `flisk tool add react`, `flisk tool add postgresql` or `flisk tool add rag` picks the resource type for you. See [Add a tool by name](../add-a-tool.md).
