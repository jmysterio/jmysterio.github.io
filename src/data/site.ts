import { z } from 'astro/zod';
import raw from './public.json' with { type: 'json' };

// Every object is strict: an unknown key in public.json fails the build instead of being silently ignored.
const text = z.string().min(1);
const words = z.array(text);
const month = z.string().regex(/^\d{4}(-\d{2})?$/, 'expected YYYY or YYYY-MM');
const https = z.url({ protocol: /^https$/ }); // blocks javascript: and other schemes in hrefs
const highlights = z.array(z.strictObject({ text }));

export const schema = z.strictObject({
  generated: z.iso.date(),
  person: z.strictObject({
    name: text,
    headline: text,
    location: text,
    workPreference: text,
    email: z.email(),
    links: z.strictObject({ github: https, linkedin: https }),
    summary: text,
  }),
  experience: z.array(
    z.strictObject({
      employer: text,
      role: text,
      start: month,
      end: z.union([month, z.literal('present')]),
      track: z.enum(['it', 'non-it']),
      highlights,
      engagements: z.array(
        z.strictObject({
          client: text,
          role: text,
          start: month,
          end: z.union([month, z.literal('present')]),
          priority: z.enum(['normal', 'low']),
          highlights,
        }),
      ),
    }),
  ),
  education: z.array(
    z.strictObject({ school: text, degree: text, field: text.nullable(), start: month, end: month }),
  ),
  certifications: words,
  skills: z.strictObject({ devops: words, salesforce: words, process: words, ai: words }),
  projects: z.array(
    z.strictObject({
      slug: z.string().regex(/^[a-z0-9-]+$/),
      name: text,
      status: z.enum(['live', 'in-progress', 'planned']),
      description: text,
      stack: words,
      devopsHighlights: words,
      liveUrl: https.nullable(),
      repoUrl: https.nullable(),
      repoNote: text.nullable(),
      caseStudy: z.strictObject({ problem: text, builtWith: text, hardDecision: text, result: text }),
    }),
  ),
  files: z.strictObject({ resumePdf: text, photos: words }),
});

const parsed = schema.safeParse(raw);
if (!parsed.success) throw new Error(`src/data/public.json is invalid:\n${z.prettifyError(parsed.error)}`);
export const site = parsed.data;

export type Project = (typeof site.projects)[number];

export const statusLabel: Record<Project['status'], string> = {
  live: 'Live',
  'in-progress': 'In progress',
  planned: 'Planned',
};

export const skillLabel: Record<keyof typeof site.skills, string> = {
  devops: 'DevOps',
  salesforce: 'Salesforce',
  process: 'Process',
  ai: 'AI',
};

// "2019-05" -> "May 2019", "2012" -> "2012", "present" -> "Present"
export function formatDate(value: string): string {
  if (value === 'present') return 'Present';
  const [year, month] = value.split('-').map(Number);
  if (!month) return String(year);
  return new Date(Date.UTC(year, month - 1)).toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export const dateRange = (start: string, end: string) => `${formatDate(start)} – ${formatDate(end)}`;

export const newestFirst = <T extends { start: string }>(items: T[]) =>
  [...items].sort((a, b) => b.start.localeCompare(a.start));
