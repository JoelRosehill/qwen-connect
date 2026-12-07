# Qwen computer assistant

<!-- impeccable:product-schema 1 -->

## Platform
web

## Stack
Plain HTML, CSS and browser JavaScript, with a dependency-free Node.js service, the existing OpenCode installation, Ollama, and Cloudflare Tunnel. Chosen for the requested local service and the installed runtimes.

## Users
Joel uses a password-protected browser controller to run tasks on the inference server or a paired Windows, macOS or Linux computer.

## Product Purpose
Chat with the installed Qwen 3.8 27B Uncensored IQ4_XS model and start or stop it remotely. The server runs inference and orchestration. OpenCode controls the Windows server; a native tool loop controls paired computers through their headless command APIs and outbound authenticated HTTPS connections.

## Operating Context
Windows PC with RTX 2080 Ti 11 GB, 16 GB RAM and Ryzen 5 2600. PC access is under the signed-in Windows user's permissions. The web service uses a public HTTPS tunnel and local-only backends.

## Capabilities and Constraints
Single requested account `joels`; password is supplied by the user and stored only as a salted hash. Session login, model controls, task cancellation, per-computer conversations, visible command activity, single-use pairing and revocation. Windows/macOS/Linux downloads have Standard and Admin variants. Commands run automatically after pairing. Standard retains normal permissions; Admin requires local UAC/sudo approval and Unix grants the requested managed passwordless sudo rule. New clients sign requests and verify server-signed jobs. Existing pairings remain supported. Routing profiles include free options requiring external provider/account/key setup. Temporary public URL changes when restarted and installed connectors need the updated address. Hardware limits context and inference speed. macOS execution needs verification on an actual Mac.

## Surface Assumptions
Simple chat with a conversation sidebar and always-visible model controls. The optional choice of simple chat versus the full OpenCode interface went unanswered during backend work; the simple chat follows the original prompt-window request.

## Product Principles
Make model state visible. Keep task execution inspectable. Require authentication for every computer-control request. Keep the language model local. Keep interface chrome out of the conversation.
