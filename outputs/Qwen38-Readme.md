# Qwen 3.8 27B Uncensored

Installed model: `orcarouter/Qwen3.8-27B-Uncensored:iq4_xs`

Saved profile: `qwen38-uncensored`

This is OrcaRouter's release of the model requested from https://huggingface.co/orcarouter/Qwen3.8-27B-Uncensored-GGUF, downloaded from the publisher's Ollama registry. IQ4_XS is a 4-bit quantization: the weights take 15.3 GB, and the image projector adds 0.93 GB, totaling about 16.2 GB on disk. Ollama verified the download checksums. The previous IQ3_XXS model was removed at your request.

## Start chatting

Double-click `Run-Qwen38.cmd` in this folder. It starts Ollama when needed and opens terminal chat with thinking disabled for quicker replies.

Alternatively, open Ollama from the Start menu, select `qwen38-uncensored`, and chat in the app. The app's thinking settings may differ from the launcher.

Terminal command:

```powershell
ollama run qwen38-uncensored --think=false
```

Type `/bye` to leave terminal chat. To enable reasoning there, type `/set think true`; to disable it again, type `/set think false`.

## Configuration and validation

Ollama was upgraded from 0.20.7 to 0.40.3 to resolve the unsupported-model-architecture loading error.

The saved profile uses a 4,096-token context, batch size 128, and 6 CPU threads. GPU offloading is selected automatically. The verified IQ4_XS run offloaded 35 layers to the RTX 2080 Ti, with approximately 7.6 GiB of model weights in GPU memory and 6.8 GiB in host memory, before caches and other runtime buffers.

The IQ4_XS text-generation test returned the correct answer to `7 multiplied by 8`. The first request took about 77 seconds, including roughly 49 seconds to load and warm up, and generated approximately 3.9 tokens per second. Long prompts can take longer to process. Image inference has not been tested.

Close memory-heavy applications before loading this model. The IQ4_XS test began with approximately 10.3 GB of free RAM and ended with approximately 1.5 GB free. Avoid increasing the context length on the current 16 GB RAM configuration.

To unload the model and release its working memory:

```powershell
ollama stop qwen38-uncensored
```

The original registry model and saved profile share the same weight files; the profile does not duplicate the large download.
