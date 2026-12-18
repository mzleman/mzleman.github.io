import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const blog = defineCollection({
	loader: glob({
		pattern: '**/index.md',
		base: './src/content/blog',
		generateId: ({ entry }) =>
			entry.replaceAll('\\', '/').replace(/\/?index\.md$/, ''),
	}),
	schema: z.object({
		title: z.string(),
		description: z.string(),
		date: z.coerce.date(),
		tags: z.array(z.string()).default([]),
		draft: z.boolean().default(false),
		showTitle: z.boolean().optional(),
		layout: z.enum(['article', 'module-index', 'topic-page']).default('article'),
		topics: z.array(z.object({
			id: z.string().min(1),
			title: z.string(),
			post: z.string().min(1).optional(),
		})).default([]),
	}),
});

const blogModules = defineCollection({
	loader: glob({
		pattern: '*/modules/*.md',
		base: './src/content/blog',
	}),
	schema: z.object({
		title: z.string(),
		label: z.string(),
		description: z.string(),
		order: z.number().int().positive(),
		draft: z.boolean().default(false),
	}),
});

const blogTopics = defineCollection({
	loader: glob({
		pattern: '*/topics/*.md',
		base: './src/content/blog',
		generateId: ({ entry }) => entry.replaceAll('\\', '/').replace(/\.md$/, ''),
	}),
	schema: z.object({ description: z.string() }),
});

export const collections = { blog, blogModules, blogTopics };
