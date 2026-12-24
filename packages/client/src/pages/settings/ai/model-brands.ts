import type { BrandId } from '@study/ui';

export interface ModelBrand {
  brand?: BrandId;
  /** A proper noun, the same in every language. */
  maker: string;
}

const named = (maker: string, brand?: BrandId): ModelBrand =>
  brand ? { maker, brand } : { maker };

/** Who runs the model: the connected account or key, by the id Study's settings give it. */
const providerBrands: Record<string, BrandId> = {
  '1': 'openai',
  huggingface: 'hugging-face',
  'openrouter-signin': 'openrouter',
  openrouter: 'openrouter',
  openai: 'openai',
  anthropic: 'anthropic',
  google: 'google',
  deepseek: 'deepseek',
  mistral: 'mistral',
  groq: 'groq',
  xai: 'xai',
  nvidia: 'nvidia',
  alibaba: 'alibaba-cloud',
  cerebras: 'cerebras',
  together: 'together',
  fireworks: 'fireworks'
};

/** Model families, recognised wherever the name appears because hosts prefix ids differently. */
const families: readonly (readonly [RegExp, ModelBrand])[] = [
  [/gemma/, named('Google', 'gemma')],
  [/gemini/, named('Google', 'gemini')],
  [/claude/, named('Anthropic', 'claude')],
  [/nemotron/, named('NVIDIA', 'nvidia')],
  [/deepseek/, named('DeepSeek', 'deepseek')],
  [/qwen|qwq|qvq/, named('Qwen', 'qwen')],
  [/kimi/, named('Moonshot AI', 'kimi')],
  [
    /mistral|mixtral|ministral|magistral|codestral|devstral|pixtral/,
    named('Mistral AI', 'mistral')
  ],
  [/grok/, named('xAI', 'grok')],
  [/llama|(^|\/)muse-/, named('Meta', 'meta')],
  [/minimax/, named('MiniMax', 'minimax')],
  [/(^|[/-])glm-/, named('Z.ai', 'z-ai')],
  [/(^|\/)(gpt|chatgpt|o\d|codex)(-|$)/, named('OpenAI', 'openai')],
  [/granite/, named('IBM', 'ibm')],
  [/hunyuan|(^|\/)hy\d/, named('Tencent', 'tencent')],
  [/ernie/, named('Baidu', 'baidu')]
];

/** The organisation before the slash in ids that Hugging Face, OpenRouter and other hosts use. */
const organisations: Record<string, ModelBrand> = {
  ai21: named('AI21 Labs'),
  allenai: named('Ai2', 'ai2'),
  amazon: named('Amazon', 'amazon'),
  anthropic: named('Anthropic', 'claude'),
  'arcee-ai': named('Arcee AI', 'arcee'),
  baidu: named('Baidu', 'baidu'),
  bytedance: named('ByteDance', 'bytedance'),
  'bytedance-seed': named('ByteDance', 'bytedance'),
  cohere: named('Cohere', 'cohere'),
  coherelabs: named('Cohere', 'cohere'),
  fireworks: named('Fireworks AI', 'fireworks'),
  google: named('Google', 'google'),
  'ibm-granite': named('IBM', 'ibm'),
  inception: named('Inception', 'inception'),
  liquid: named('Liquid AI', 'liquid'),
  liquidai: named('Liquid AI', 'liquid'),
  meta: named('Meta', 'meta'),
  'meta-llama': named('Meta', 'meta'),
  'meta-models': named('Meta', 'meta'),
  microsoft: named('Microsoft', 'microsoft'),
  minimax: named('MiniMax', 'minimax'),
  minimaxai: named('MiniMax', 'minimax'),
  mistralai: named('Mistral AI', 'mistral'),
  moonshotai: named('Moonshot AI', 'kimi'),
  nousresearch: named('Nous Research', 'nous-research'),
  nvidia: named('NVIDIA', 'nvidia'),
  openai: named('OpenAI', 'openai'),
  openrouter: named('OpenRouter', 'openrouter'),
  perplexity: named('Perplexity', 'perplexity'),
  primeintellect: named('Prime Intellect'),
  'prime-intellect': named('Prime Intellect'),
  qwen: named('Qwen', 'qwen'),
  rekaai: named('Reka AI'),
  stepfun: named('StepFun', 'stepfun'),
  'stepfun-ai': named('StepFun', 'stepfun'),
  tencent: named('Tencent', 'tencent'),
  thinkingmachines: named('Thinking Machines'),
  upstage: named('Upstage', 'upstage'),
  'x-ai': named('xAI', 'grok'),
  xiaomi: named('Xiaomi', 'xiaomi'),
  xiaomimimo: named('Xiaomi', 'xiaomi'),
  'z-ai': named('Z.ai', 'z-ai'),
  'zai-org': named('Z.ai', 'z-ai')
};

const words = (slug: string) =>
  slug.replace(/[-_]+/g, ' ').replace(/(^| )\p{Ll}/gu, (letter) => letter.toUpperCase());

/**
 * A finetune names its base family too, so an organisation Study knows decides first.
 * `maker` is the name the provider's own listing gives it.
 */
export function modelBrand(id: string, provider: ModelBrand, maker?: string): ModelBrand {
  // OpenRouter marks ids that follow the newest version with a leading tilde.
  const [organisation = '', ...rest] = id.replace(/^~/, '').split('/');
  const known = rest.length > 0 ? organisations[organisation.toLowerCase()] : undefined;
  const family = families.find(([pattern]) => pattern.test(id.toLowerCase()))?.[1];

  if (known) return family?.maker === known.maker ? family : known;

  if (family) return family;

  // Paths such as `accounts/fireworks/models/x` name the host, not a maker.
  return rest.length === 1 ? named(maker ?? words(organisation)) : provider;
}

export const providerBrand = (provider: 1 | string, maker: string): ModelBrand =>
  named(maker, providerBrands[String(provider)]);
