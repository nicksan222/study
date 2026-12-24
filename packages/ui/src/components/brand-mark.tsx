import ai2 from '#assets/brands/ai2.svg';
import alibabaCloud from '#assets/brands/alibaba-cloud.svg';
import amazon from '#assets/brands/amazon.svg';
import anthropic from '#assets/brands/anthropic.svg';
import arcee from '#assets/brands/arcee.svg';
import baidu from '#assets/brands/baidu.svg';
import bytedance from '#assets/brands/bytedance.svg';
import cerebras from '#assets/brands/cerebras.svg';
import claude from '#assets/brands/claude.svg';
import cohere from '#assets/brands/cohere.svg';
import deepseek from '#assets/brands/deepseek.svg';
import fireworks from '#assets/brands/fireworks.svg';
import gemini from '#assets/brands/gemini.svg';
import gemma from '#assets/brands/gemma.svg';
import google from '#assets/brands/google.svg';
import grok from '#assets/brands/grok.svg';
import groq from '#assets/brands/groq.svg';
import huggingFace from '#assets/brands/hugging-face.svg';
import ibm from '#assets/brands/ibm.svg';
import inception from '#assets/brands/inception.svg';
import kimi from '#assets/brands/kimi.svg';
import liquid from '#assets/brands/liquid.svg';
import meta from '#assets/brands/meta.svg';
import microsoft from '#assets/brands/microsoft.svg';
import minimax from '#assets/brands/minimax.svg';
import mistral from '#assets/brands/mistral.svg';
import nousResearch from '#assets/brands/nous-research.svg';
import nvidia from '#assets/brands/nvidia.svg';
import openai from '#assets/brands/openai.svg';
import openrouter from '#assets/brands/openrouter.svg';
import perplexity from '#assets/brands/perplexity.svg';
import qwen from '#assets/brands/qwen.svg';
import stepfun from '#assets/brands/stepfun.svg';
import tencent from '#assets/brands/tencent.svg';
import together from '#assets/brands/together.svg';
import upstage from '#assets/brands/upstage.svg';
import xai from '#assets/brands/xai.svg';
import xiaomi from '#assets/brands/xiaomi.svg';
import zAi from '#assets/brands/z-ai.svg';

import { cn } from '../utils.ts';

/** Each logo carries its brand's ink, so it is only ever drawn on the matching brand background. */
const brands = {
  ai2: { logo: ai2, background: 'var(--theme-white)' },
  'alibaba-cloud': { logo: alibabaCloud, background: 'var(--brand-alibaba-cloud)' },
  amazon: { logo: amazon, background: 'var(--theme-white)' },
  anthropic: { logo: anthropic, background: 'var(--brand-anthropic)' },
  arcee: { logo: arcee, background: 'var(--theme-white)' },
  baidu: { logo: baidu, background: 'var(--theme-white)' },
  bytedance: { logo: bytedance, background: 'var(--theme-white)' },
  cerebras: { logo: cerebras, background: 'var(--theme-white)' },
  claude: { logo: claude, background: 'var(--brand-claude)' },
  cohere: { logo: cohere, background: 'var(--theme-white)' },
  deepseek: { logo: deepseek, background: 'var(--brand-deepseek)' },
  fireworks: { logo: fireworks, background: 'var(--brand-fireworks)' },
  gemini: { logo: gemini, background: 'var(--theme-white)' },
  gemma: { logo: gemma, background: 'var(--theme-white)' },
  google: { logo: google, background: 'var(--theme-white)' },
  grok: { logo: grok, background: 'var(--theme-black)' },
  groq: { logo: groq, background: 'var(--brand-groq)' },
  'hugging-face': { logo: huggingFace, background: 'var(--brand-hugging-face)' },
  ibm: { logo: ibm, background: 'var(--brand-ibm)' },
  inception: { logo: inception, background: 'var(--theme-white)' },
  kimi: { logo: kimi, background: 'var(--brand-kimi)' },
  liquid: { logo: liquid, background: 'var(--theme-white)' },
  meta: { logo: meta, background: 'var(--brand-meta)' },
  microsoft: { logo: microsoft, background: 'var(--theme-white)' },
  minimax: { logo: minimax, background: 'var(--theme-white)' },
  mistral: { logo: mistral, background: 'var(--brand-mistral)' },
  'nous-research': { logo: nousResearch, background: 'var(--theme-white)' },
  nvidia: { logo: nvidia, background: 'var(--brand-nvidia)' },
  openai: { logo: openai, background: 'var(--theme-black)' },
  openrouter: { logo: openrouter, background: 'var(--brand-openrouter)' },
  perplexity: { logo: perplexity, background: 'var(--brand-perplexity)' },
  qwen: { logo: qwen, background: 'var(--theme-white)' },
  stepfun: { logo: stepfun, background: 'var(--theme-white)' },
  tencent: { logo: tencent, background: 'var(--theme-white)' },
  together: { logo: together, background: 'var(--theme-white)' },
  upstage: { logo: upstage, background: 'var(--theme-white)' },
  xai: { logo: xai, background: 'var(--theme-black)' },
  xiaomi: { logo: xiaomi, background: 'var(--theme-white)' },
  'z-ai': { logo: zAi, background: 'var(--brand-z-ai)' }
} as const satisfies Record<string, { logo: string; background: string }>;

export type BrandId = keyof typeof brands;

/**
 * A brand's logo on its own colours. Decorative: the name always stands beside it.
 * Without a known brand it shows the initial of `name` on a neutral tile.
 */
export function BrandMark({
  brand,
  name,
  size = 'md',
  className
}: {
  brand?: BrandId;
  name: string;
  /** From a filter chip up to the picker's preview panel. */
  size?: 'sm' | 'md' | 'card' | 'tile' | 'hero';
  className?: string;
}) {
  const mark = brand && brands[brand];

  return (
    <span
      aria-hidden="true"
      className={cn('ui-brand-mark', className)}
      data-size={size}
      style={mark && { background: mark.background }}
    >
      {mark ? (
        <img key={brand} src={mark.logo} alt="" draggable={false} />
      ) : (
        <span>{Array.from(name.trim())[0]?.toLocaleUpperCase()}</span>
      )}
    </span>
  );
}
