import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const context = vm.createContext({ window: {} });
for (const file of ["gpus", "models", "embedding-models", "audio-models", "ocr-models", "model-metadata", "api-models", "licenses"]) {
  vm.runInContext(fs.readFileSync(`data/${file}.js`, "utf8"), context);
}
const data = context.window.LLM_GPU_CHECKER_DATA;

test("LFM3 hybrid cache stays conservative and MLX uses the verified runtime and precision", () => {
  const context = vm.createContext({ window: {} });
  const model = data.models.find((row) => row.name === "LFM3 1.7B");
  assert.equal(model.params, 1.728801536);
  assert.equal(model.context * 1024, 262144);
  assert.equal(model.tags.includes("coding"), false);
  assert.equal(data.modelMetadata[model.name].verifiedAt, "2026-11-10");
  vm.runInContext(fs.readFileSync("features/estimation-engine.js", "utf8"), context);
  context.model = model;
  const kv = vm.runInContext("estimateKvCacheGb(model, {context:4096,concurrency:1,kvMeta:{factor:1}})", context);
  const bounded = (2 * 4 * 128 * 2 * (6 * 4096 + 5 * 256) + 13 * 2048 * 7 * 2) / 1e9;
  assert.ok(kv > bounded);
  assert.equal(kv, (2 * 11 * 4 * 128 * 4096 * 2 + 13 * 2048 * 7 * 2) / 1e9);
  const source = fs.readFileSync("app.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("function buildOllamaCommand("), source.indexOf("function buildOllamaModelName(")), context);
  context.uiLanguage = "en";
  assert.match(vm.runInContext('buildLlamaCppCommand(model, {id:"q4",label:"Q4_K_M"}, {context:4096})', context), /b11960/);
  const launch = vm.runInContext('buildMlxCommand(model, {bits:4.8}, {outputTokens:512})', context);
  assert.match(launch, /mlx-vlm>=0.7.11/);
  assert.match(launch, /python -m mlx_vlm.generate/);
  assert.match(launch, /--enable-thinking/);
  assert.match(launch, /--max-tokens 512/);
  assert.doesNotMatch(vm.runInContext('buildMlxCommand(model, {bits:16}, {outputTokens:512})', context), /python -m|pip install/);
  assert.doesNotMatch(vm.runInContext('buildMlxCommand(model, {bits:3.4}, {outputTokens:512})', context), /python -m|pip install/);
});

test("DSpark companion release does not become a standalone model or inflate base estimates", () => {
  const targets = data.models.filter((row) => row.name === "LFM2.5 24B A2B");
  assert.equal(targets.length, 1);
  assert.equal(data.models.some((row) => /DSpark/i.test(row.name)), false);
  assert.equal(targets[0].params, 23.97158528);
  assert.match(targets[0].summary.en, /target-only/);
  assert.match(targets[0].summary.ko, /드래프트 미사용/);
  const metadata = data.modelMetadata[targets[0].name];
  assert.equal(metadata.verifiedAt, "2026-10-26");
  assert.equal(metadata.speculativeDraft.standalone, false);
  assert.equal(metadata.speculativeDraft.estimatedByDefault, false);
  assert.equal(metadata.qualityBenchmark.value, 48.09);
  assert.match(metadata.speculativeDraft.ggufSourceUrl, /LiquidAI\/LFM2.5-24B-A2B-DSpark-GGUF$/);
});

test("October review uses actual LFM checkpoint and Qwen embedding weights", () => {
  const model = data.models.find((row) => row.name === "LFM2.5 24B A2B");
  assert.equal(model.params, 23.97158528);
  assert.equal(model.active, 2.45);
  assert.equal(model.context * 1024, 131072);
  assert.equal(model.kvCacheProfile.attentionLayers, 10);
  assert.equal(model.kvCacheProfile.convLayers, 30);
  assert.equal(data.modelMetadata[model.name].qualityBenchmark.value, 48.09);
  assert.match(data.modelMetadata[model.name].qualityBenchmark.metric, /temperature 1.0/);
  for (const [size, params] of [["0.6B", 0.595776512], ["4B", 4.021774336], ["8B", 7.567295488]]) {
    assert.equal(data.embeddingModels.find((row) => row.name === `Qwen/Qwen3-Embedding-${size}`).params, params);
  }
  vm.runInContext(fs.readFileSync("features/estimation-engine.js", "utf8"), context);
  context.model = model;
  const base = vm.runInContext("estimateKvCacheGb(model, {context:4096,concurrency:1,kvMeta:{factor:1}})", context);
  assert.ok(Math.abs(base - 0.08425472) < 1e-10);
  assert.equal(vm.runInContext("estimateKvCacheGb(model, {context:4096,concurrency:2,kvMeta:{factor:1}})", context), base * 2);
  const appSource = fs.readFileSync("app.js", "utf8");
  vm.runInContext(appSource.slice(appSource.indexOf("function buildOllamaCommand("), appSource.indexOf("function buildOllamaModelName(")), context);
  context.uiLanguage = "en";
  assert.match(vm.runInContext('buildOllamaCommand(model, {id:"q4",label:"Q4_K_M"}, {context:4096})', context), /llama-cli -hf LiquidAI\/LFM2.5-24B-A2B-GGUF:Q4_K_M/);
  assert.match(vm.runInContext('buildLlamaCppCommand(model, {id:"q2",label:"Q2_K"}, {context:4096})', context), /no official download/);
  assert.match(vm.runInContext('buildMlxCommand(model, {bits:4.8}, {outputTokens:512})', context), /LiquidAI\/LFM2.5-24B-A2B-MLX-4bit/);
});

test("MiniCPM5 uses checkpoint parameters and separates publisher evaluation from measurements", () => {
  const model = data.models.find((row) => row.name === "MiniCPM5 2B");
  assert.equal(model.params, 2.51675648);
  assert.equal(model.active, model.params);
  assert.equal(model.context * 1024, 131072);
  assert.equal(model.license, "Apache 2.0");
  const metadata = data.modelMetadata[model.name];
  assert.equal(metadata.verifiedAt, "2026-10-12");
  assert.equal(metadata.qualityBenchmark.value, 70.8);
  assert.match(metadata.qualityBenchmark.metric, /OpenBMB/);
  assert.equal(metadata.releaseDate, undefined);
});

test("GPU preset counts exclude the custom-input placeholder", () => {
  assert.equal(data.gpus.filter((gpu) => gpu.id === "custom").length, 1);
  assert.equal(data.gpus.filter((gpu) => gpu.id !== "custom").length, 162);
  const source = fs.readFileSync("app.js", "utf8");
  assert.doesNotMatch(source, /\$\{GPU_PRESETS\.length\}/);
});

test("M5 GPU bins have distinct official bandwidth and conservative unified budgets", () => {
  for (const [id, bandwidth, memory] of [["m5-32", 153, 32], ["m5pro-64", 307, 64], ["m5max-36", 460, 36], ["m5max-64", 614, 64], ["m5max-128", 614, 128]]) {
    const gpu = data.gpus.find((item) => item.id === id);
    assert.equal(gpu.bandwidth, bandwidth);
    assert.equal(gpu.vram, memory);
    assert.equal(gpu.gpuUsableMemoryGb, memory * 0.75);
    assert.equal(gpu.memoryType, "unified");
    assert.equal(gpu.verifiedAt, "2026-09-30");
    assert.ok(gpu.runtimes.includes("MLX"));
  }
});

test("rack accelerators use per-GPU memory and require a system quote", () => {
  for (const [id, memory, bandwidth] of [["rubin-288", 288, 22000], ["mi455x-432", 432, 23300]]) {
    const gpu = data.gpus.find((item) => item.id === id);
    assert.equal(gpu.vram, memory);
    assert.equal(gpu.bandwidth, bandwidth);
    assert.equal(gpu.requiresSystemQuote, true);
    assert.equal(gpu.enterpriseOnly, true);
    assert.equal(gpu.formFactor, "datacenter");
    assert.equal(gpu.msrpUsd, undefined);
  }
});

test("checkpoint counts include auxiliary encoders and MoE uses full weights", () => {
  const qwen = data.models.find((item) => item.name === "Qwen3.5 9B");
  assert.ok(qwen.params > 9.6);
  const liquid = data.models.find((item) => item.name === "LFM2.5 8B A1B");
  assert.ok(liquid.params > 8.4);
  assert.equal(liquid.active, 1.5);
  const nano = data.models.find((item) => item.name === "Nemotron 3 Nano 30B A3B");
  assert.ok(nano.params > 31);
  assert.equal(nano.active, 3.5);
  const asr = data.audioModels.find((item) => item.name === "Qwen3-ASR 1.7B");
  assert.ok(asr.params > 2.3);
});

test("new audio speed is explicitly unknown and S2 Pro is noncommercial", () => {
  const rows = data.audioModels.filter((item) => item.speedStatus === "unverified");
  assert.equal(rows.length, 10);
  for (const row of rows) {
    assert.equal(row.realtimeBase, 0);
    assert.ok(data.modelMetadata[row.name].sourceUrl.startsWith("https://huggingface.co/"));
    const policy = data.modelLicensePolicies[row.name] || data.licensePolicies[row.license];
    assert.ok(policy, `${row.name} must have a license policy`);
  }
  assert.equal(data.modelLicensePolicies["Fish Audio S2 Pro"].commercialUse, "noncommercial");
});

test("December open models are catalogued with source-backed memory and speed caveats", () => {
  const qwen4 = data.models.find((row) => row.name === "Qwen4-35B-A3B");
  assert.equal(qwen4.params, 57);
  assert.equal(qwen4.active, 3.8);
  assert.equal(qwen4.context, 1024);
  assert.match(qwen4.summary.en, /generic estimates/);
  assert.equal(data.modelMetadata[qwen4.name].verifiedAt, "2026-12-07");

  const inkling = data.models.find((row) => row.name === "Inkling 2 Mini");
  assert.equal(inkling.params, 26.4);
  assert.equal(inkling.active, 5.4);
  assert.match(inkling.summary.en, /mixed precision/);
  assert.equal(data.modelMetadata[inkling.name].qualityBenchmark.value, 20.1);

  const rumble = data.audioModels.find((row) => row.name === "Rumble-2-Flash");
  assert.equal(rumble.params, 0.5);
  assert.equal(rumble.realtimeBase, 0);
  assert.equal(rumble.speedStatus, "unverified");

  const paddle = data.ocrModels.find((row) => row.name === "PaddlePaddle/PaddleOCR-VL-1.8");
  assert.equal(paddle.params, 0.9);
  assert.equal(data.modelMetadata[paddle.name].qualityBenchmark.value, 97.44);
  assert.match(data.modelMetadata[paddle.name].qualityBenchmark.note, /파이프라인/);
});

test("quality evaluation conditions remain separate and GLM uses its publisher", () => {
  const small = data.modelMetadata["Qwen3.5 0.8B"].qualityBenchmark;
  assert.equal(small.value, 42.3);
  assert.match(small.metric, /thinking/);
  const liquid = data.modelMetadata["LFM2.5 2.6B"].qualityBenchmark;
  assert.match(liquid.metric, /Liquid harness/);
  assert.equal(data.modelMetadata["GLM-5.3-Flash"].sourceUrl, "https://huggingface.co/zai-org/GLM-5.3-Flash");
});

test("API catalog is separate and contains standard rather than batch/fast prices", () => {
  const expected = {
    "openai-gpt-6-astra": [10, 1, 50],
    "openai-gpt-6.1-sol": [2, 0.1, 10],
    "openai-gpt-6-luna": [0.1, 0.01, 0.5],
    "anthropic-claude-opus-5.5": [4, 0.2, 20],
    "anthropic-claude-sonnet-5.5": [2, 0.1, 10],
    "anthropic-claude-fable-5.1": [10, 0.25, 50],
    "google-gemini-3.8-flash": [0.75, 0.075, 3.75],
    "deepseek-v4.1-flash": [0.3, 0.006, 1.2],
    "mistral-medium-3.5": [1.5, 0.15, 7.5],
    "mistral-small-4": [0.15, 0.015, 0.6],
  };
  for (const [id, prices] of Object.entries(expected)) {
    const row = data.apiModels.find((item) => item.id === id);
    assert.deepEqual([row.inputPerMTokUsd, row.cachedInputPerMTokUsd, row.outputPerMTokUsd], prices);
    assert.equal(row.verifiedAt, id === "anthropic-claude-sonnet-5.5" ? "2026-11-23" : "2026-09-30");
    assert.equal(row.params, undefined);
    // An open-weight family can also be hosted by an API provider. The
    // pricing record must still remain separate from local sizing records.
    assert.equal(Object.hasOwn(row, "active"), false);
  }
  assert.equal(data.apiModels.length, 18);
  assert.match(data.apiModels.find((item) => item.id === "deepseek-v4.1-flash").note.en, /Peak rates/);
  assert.match(data.apiModels.find((item) => item.id === "google-gemini-3.8-flash").note.en, /2027-01-01/);
});

test("2026-12-14 verified model and hardware additions keep evidence caveats", () => {
  const sage = data.models.find((row) => row.name === "Sage-Evolve-35B");
  assert.equal(sage.params, 36);
  assert.equal(sage.active, 3);
  assert.equal(data.modelMetadata[sage.name].verifiedAt, "2026-12-14");
  for (const name of ["qvac/VisionPsy2-490M", "qvac/VisionPsy2-850M"]) {
    const row = data.ocrModels.find((item) => item.name === name);
    assert.equal(row.speedStatus, "unverified");
    assert.match(row.summary.en, /KV upper bound/);
    assert.equal(data.modelMetadata[name].verifiedAt, "2026-12-14");
  }
  for (const name of ["TranscribePsy2-0.6B", "TranscribePsy2-250M-EU-sub", "Phonon 40M Korean"]) {
    const row = data.audioModels.find((item) => item.name === name);
    assert.equal(row.realtimeBase, 0);
    assert.equal(row.speedStatus, "unverified");
    assert.equal(data.modelMetadata[name].verifiedAt, "2026-12-14");
  }
  assert.equal(data.audioModels.find((row) => row.name === "Phonon 40M Korean").license, "CC BY-NC 4.0");
  assert.equal(data.apiModels.find((row) => row.id === "openai-gpt-6.3-astra").inputPerMTokUsd, 8);
  assert.equal(data.apiModels.find((row) => row.id === "openai-gpt-6.3-astra").outputPerMTokUsd, 40);
  assert.equal(data.apiModels.find((row) => row.id === "openai-gpt-6.3-astra").verifiedAt, "2026-12-14");
  assert.equal(data.apiPricingMeta.verifiedAt, "2026-12-14");
  assert.ok(data.gpus.some((row) => row.id === "m6-32" && row.vram === 32 && row.bandwidth === 170 && row.requiresSystemQuote && row.msrpUsd === undefined));
  assert.ok(data.gpus.some((row) => row.id === "m5ultra-512" && row.vram === 512 && row.requiresSystemQuote));
});


test("Qwen3.8 weight budgets include checkpoint auxiliary components", () => {
  const dense = data.models.find((row) => row.name === "Qwen3.8 27B");
  const moe = data.models.find((row) => row.name === "Qwen3.8-Flash-Next");
  assert.equal(dense.params, 27.781427952);
  assert.equal(moe.params, 179.999981424);
  assert.equal(moe.active, 6);
  // 125B core alone would undercount the 51B n-gram and 4B MTP weights.
  assert.ok(moe.params * 2 > 359);
  assert.match(moe.summary.en, /4B MTP/);
  assert.match(moe.summary.en, /not measurements/);
  assert.match(dense.summary.en, /vision encoder/);
  for (const model of [dense, moe]) {
    const meta = data.modelMetadata[model.name];
    assert.equal(meta.checkpointParameters / 1e9, model.params);
    assert.equal(meta.verifiedAt, "2026-11-16");
  }
});


test("Large 4 weights use published GGUF shards plus projector and unverified speeds stay separate", () => {
  const model = data.models.find((row) => row.name === "Mistral Large 4 1T A52B");
  assert.equal(model.params, 1000);
  assert.equal(model.active, 52);
  assert.equal(model.context * 1024, 1048576);
  assert.equal(model.speedStatus, "unverified");
  assert.equal(model.weightBytesByQuant.q4, 634802244608 + 3444696416);
  assert.equal(model.weightBytesByQuant.fp16, 2098861021920 + 3444696416);
  assert.equal(data.licensePolicies[model.license].commercialUse, "conditional");
  const ctx = vm.createContext({window: {}, model, uiLanguage: "en"});
  vm.runInContext(fs.readFileSync("features/estimation-engine.js", "utf8"), ctx);
  assert.equal(vm.runInContext('estimateModelWeightsGb(model, {id:"q4",bytesPerB:0.6})', ctx), (634802244608 + 3444696416) / 1e9 * 1.08);
  assert.equal(vm.runInContext('estimateSpeed(model, {}, {}, "A").perRequest', ctx), 0);
  const source = fs.readFileSync("app.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("function buildOllamaCommand("), source.indexOf("function buildOllamaModelName(")), ctx);
  assert.match(vm.runInContext('buildLlamaCppCommand(model, {id:"q4",label:"Q4_K_M"}, {context:4096})', ctx), /llama serve -hf ggml-org\/Mistral-Large-4-1T-A52B-GGUF:Q4_K_M/);
  assert.match(vm.runInContext('buildLlamaCppCommand(model, {id:"fp16",label:"FP16"}, {context:4096})', ctx), /:BF16/);
  assert.doesNotMatch(vm.runInContext('buildLlamaCppCommand(model, {id:"q6",label:"Q6_K"}, {context:4096})', ctx), /llama serve/);
  assert.doesNotMatch(vm.runInContext('buildMlxCommand(model, {bits:4.8}, {})', ctx), /pip install|python -m/);
});

test("LFM3 vision uses full checkpoint BF16 and withholds uncalibrated page throughput", () => {
  const model = data.ocrModels.find((row) => row.name === "LiquidAI/LFM3-VL-2B");
  assert.equal(model.params, 1.918181888);
  assert.deepEqual(Array.from(model.precisions), ["bf16"]);
  assert.equal(model.kvHeads, 4);
  assert.equal(model.patchSize, 16);
  assert.equal(model.speedStatus, "unverified");
  assert.equal(data.modelMetadata[model.name].qualityBenchmark.value, 45.7);
  const ctx = vm.createContext({window: {}, model});
  vm.runInContext(fs.readFileSync("features/estimation-engine.js", "utf8"), ctx);
  assert.equal(vm.runInContext('estimateOcrThroughput(model, {}, {}, "A")', ctx), 0);
  ctx.uiLanguage = "en";
  const source = fs.readFileSync("app.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("function buildNonGenerativeCommand("), source.indexOf("function renderDetailMetric(")), ctx);
  const command = vm.runInContext('buildNonGenerativeCommand(model, {})', ctx);
  assert.match(command, /transformers>=5.21.0/);
  assert.match(command, /AutoModelForImageTextToText/);
  assert.match(command, /dtype=torch.bfloat16/);
  assert.match(command, /max_new_tokens=512/);
  assert.doesNotMatch(command, /vllm serve/);

});


test("Aion preview uses full BF16 weights, bounded runtime claims and conservative hybrid KV", () => {
  const model = data.models.find((row) => row.name === "Aion 1.0 Instruct 2.3B");
  assert.equal(model.params, 2.288831488);
  assert.equal(model.context * 1024, 32768);
  assert.equal(model.tags.includes("korean"), false);
  assert.equal(model.license, "MIT");
  assert.equal(data.modelMetadata[model.name].qualityBenchmark.value, 33.35);
  const hardware = {context:4096,concurrency:1,ram:32,kvMeta:{factor:1},runtime:"transformers",outputTokens:512};
  const ctx = vm.createContext({window:{}, model, hardware, uiLanguage:"en", QUANTS:[{id:"auto"},{id:"q4",label:"Q4_K_M",bytesPerB:0.6},{id:"fp16",label:"FP16/BF16",bytesPerB:2}]});
  vm.runInContext(fs.readFileSync("features/estimation-engine.js", "utf8"), ctx);
  ctx.getEffectiveVram = () => 32;
  ctx.buildReason = () => "Memory estimate";
  const estimate = vm.runInContext('estimateModel(model, "auto", hardware)', ctx);
  assert.equal(estimate.quant.id, "fp16");
  assert.equal(estimate.weightsGb, 2.288831488 * 2 * 1.08);
  assert.equal(estimate.kvGb, 2 * 28 * 8 * 128 * 4096 * 2 / 1e9);
  assert.equal(estimate.speed, 0);
  assert.equal(estimate.speedUnverified, true);
  const frontier = fs.readFileSync("features/value-frontier.js", "utf8").replace("{ render, compute };", "{ render, compute, estimateVram };");
  vm.runInContext(frontier, ctx);
  assert.equal(vm.runInContext("window.AIHardwareValueFrontier.estimateVram(model)",ctx), null);
  assert.equal(vm.runInContext('estimateModel(model, "q4", hardware).grade',ctx), "F");
  assert.equal(vm.runInContext('estimateModel(model, "fp16", {...hardware,runtime:"llamacpp"}).grade',ctx), "F");
  assert.equal(vm.runInContext('computeConcurrencyBounds(model, {id:"q4"}, hardware).recommendedN',ctx), 0);
  const source = fs.readFileSync("app.js", "utf8");
  vm.runInContext(source.slice(source.indexOf("function buildPublisherTransformersCommand("), source.indexOf("function buildOllamaModelName(")),ctx);
  const launch=vm.runInContext('buildOllamaCommand(model, {id:"fp16"}, hardware)',ctx);
  assert.match(launch,/microsoft\/Aion-1.0-Instruct-2.3B/);
  assert.match(launch,/trust_remote_code=True/);
  assert.match(launch,/dtype="auto"/);
  assert.match(launch,/apply_chat_template/);
  assert.doesNotMatch(vm.runInContext('buildLlamaCppCommand(model, {id:"q4"}, hardware)',ctx),/AutoModel|llama-cli|ollama run/);
  assert.doesNotMatch(vm.runInContext('buildMlxCommand(model, {id:"fp16"}, hardware)',ctx),/mlx_lm|pip install/);
});


test("November API refresh separates standard text pricing from batch and long-prompt surcharges", () => {
  const expected = {"openai-gpt-6.2-astra":[8,0.4,40],"openai-gpt-6.2-sol":[2,0.1,10],"anthropic-claude-fable-5.2":[8,0.2,40],"anthropic-claude-haiku-5.5":[0.1,0.01,0.5]};
  for(const [id,prices] of Object.entries(expected)) {
    const model=data.apiModels.find((row)=>row.id===id);
    assert.deepEqual([model.inputPerMTokUsd,model.cachedInputPerMTokUsd,model.outputPerMTokUsd],prices);
    assert.equal(model.verifiedAt,"2026-11-23");
    assert.equal(model.params,undefined);
  }
  assert.match(data.apiModels.find((row)=>row.id==="anthropic-claude-haiku-5.5").note.en,/100,000/);
});
