import { AddIcon } from '@study/icons';
import type { CSSProperties } from 'react';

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
import evernote from '#assets/brands/evernote.svg';
import fireworks from '#assets/brands/fireworks.svg';
import gemini from '#assets/brands/gemini.svg';
import gemma from '#assets/brands/gemma.svg';
import googleKeep from '#assets/brands/google-keep.svg';
import google from '#assets/brands/google.svg';
import grok from '#assets/brands/grok.svg';
import groq from '#assets/brands/groq.svg';
import huggingFace from '#assets/brands/hugging-face.svg';
import ibm from '#assets/brands/ibm.svg';
import inception from '#assets/brands/inception.svg';
import kimi from '#assets/brands/kimi.svg';
import liquid from '#assets/brands/liquid.svg';
import logseq from '#assets/brands/logseq.svg';
import markdown from '#assets/brands/markdown.svg';
import meta from '#assets/brands/meta.svg';
import microsoft from '#assets/brands/microsoft.svg';
import minimax from '#assets/brands/minimax.svg';
import mistral from '#assets/brands/mistral.svg';
import notion from '#assets/brands/notion.svg';
import nousResearch from '#assets/brands/nous-research.svg';
import nvidia from '#assets/brands/nvidia.svg';
import obsidian from '#assets/brands/obsidian.svg';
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

/** Each logo carries its brand's ink, so it is only ever drawn on the light brand gradient. */
const brands = {
  ai2,
  'alibaba-cloud': alibabaCloud,
  amazon,
  anthropic,
  arcee,
  baidu,
  bytedance,
  cerebras,
  claude,
  cohere,
  deepseek,
  evernote,
  fireworks,
  gemini,
  gemma,
  google,
  'google-keep': googleKeep,
  grok,
  groq,
  'hugging-face': huggingFace,
  ibm,
  inception,
  kimi,
  liquid,
  logseq,
  markdown,
  meta,
  microsoft,
  minimax,
  mistral,
  notion,
  'nous-research': nousResearch,
  nvidia,
  obsidian,
  openai,
  openrouter,
  perplexity,
  qwen,
  stepfun,
  tencent,
  together,
  upstage,
  xai,
  xiaomi,
  'z-ai': zAi
} as const satisfies Record<string, string>;

export type BrandId = keyof typeof brands;

/**
 * A brand's logo on a soft gradient of its colours. Decorative: the name always stands beside it.
 * Without a known brand it shows the initial of `name` on a neutral tile, and without a name
 * an empty place still to be filled.
 */
export function BrandMark({
  brand,
  name,
  size = 'md',
  className
}: {
  brand?: BrandId;
  name?: string;
  /** From a filter chip up to the picker's preview panel. */
  size?: 'sm' | 'md' | 'card' | 'hero';
  className?: string;
}) {
  const logo = brand && brands[brand];

  return (
    <span
      aria-hidden="true"
      className={cn('ui-brand-mark', className)}
      data-size={size}
      data-empty={!name || undefined}
      data-brand={brand}
      style={
        brand &&
        ({
          '--brand-1': `var(--brand-${brand}-1)`,
          '--brand-2': `var(--brand-${brand}-2)`
        } as CSSProperties)
      }
    >
      {logo ? (
        <img key={brand} src={logo} alt="" draggable={false} />
      ) : name ? (
        <span>{Array.from(name.trim())[0]?.toLocaleUpperCase()}</span>
      ) : (
        <AddIcon />
      )}
    </span>
  );
}
