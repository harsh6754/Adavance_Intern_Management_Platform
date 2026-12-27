import { Router, Request, Response } from 'express';
import { query, queryOne } from '../db';
import { authenticate } from '../middleware/auth';
import { requirePlatformAdmin } from '../middleware/rbac';

const router = Router();

interface LandingPageContentRow {
  section_key: string;
  content_value: Record<string, unknown>;
}

interface LandingPageFeatureRow {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  icon_name: string | null;
  order_index: number;
}

interface LandingPageMediaRow {
  id: string;
  name: string;
  alt_text: string | null;
  file_url: string;
  mime_type: string | null;
  section_key: string | null;
  status: string;
}

const defaultHero = {
  badge: 'Customer-ready intern operations platform',
  title: 'Manage interns, assign work, and grow talent from one modern workspace.',
  subtitle:
    'A complete platform for task assignment, document sharing, attendance, analytics, and communication—built to help organizations run internship programs with clarity and confidence.',
  ctaText: 'Get Started',
  ctaUrl: '/register',
  secondaryCtaText: 'Explore Features',
  secondaryCtaUrl: '#features',
};

const defaultFeatureIntro = {
  title: 'Everything needed to run a structured, high-impact internship program.',
  subtitle: 'From onboarding to performance reviews, this experience keeps every stakeholder aligned.',
};

const defaultConnectedWorkspace = {
  title: 'A complete platform designed for modern teams.',
  subtitle: 'From task execution to performance reviews, the experience is built to feel polished, intuitive, and ready for enterprise use.',
  employeeTitle: 'Employee Dashboard',
  employeeDescription: 'Assign work and review progress',
  internTitle: 'Intern Dashboard',
  internDescription: 'View tasks and access resources',
  analyticsTitle: 'Analytics',
  analyticsDescription: 'Track performance and productivity',
  sessionsTitle: 'Online Sessions',
  sessionsDescription: 'Host remote learning and check-ins',
};

router.get('/public', async (_req: Request, res: Response) => {
  try {
    const heroRow = await queryOne<LandingPageContentRow>(
      `SELECT section_key, content_value FROM landing_page_content WHERE section_key = 'hero' AND status = 'PUBLISHED' ORDER BY updated_at DESC LIMIT 1`
    );
    const featureIntroRow = await queryOne<LandingPageContentRow>(
      `SELECT section_key, content_value FROM landing_page_content WHERE section_key = 'features_intro' AND status = 'PUBLISHED' ORDER BY updated_at DESC LIMIT 1`
    );
    const connectedWorkspaceRow = await queryOne<LandingPageContentRow>(
      `SELECT section_key, content_value FROM landing_page_content WHERE section_key = 'connected_workspace' AND status = 'PUBLISHED' ORDER BY updated_at DESC LIMIT 1`
    );
    const benefitsRow = await queryOne<LandingPageContentRow>(
      `SELECT section_key, content_value FROM landing_page_content WHERE section_key = 'benefits' AND status = 'PUBLISHED' ORDER BY updated_at DESC LIMIT 1`
    );
    const features = await query<LandingPageFeatureRow>(
      `SELECT id, title, description, image_url, icon_name, order_index FROM landing_page_features WHERE status = 'PUBLISHED' ORDER BY order_index ASC, created_at ASC`
    );
    const media = await query<LandingPageMediaRow>(
      `SELECT id, name, alt_text, file_url, mime_type, section_key, status FROM landing_page_media WHERE status = 'PUBLISHED' ORDER BY created_at DESC`
    );

    res.json({
      hero: heroRow?.content_value ?? defaultHero,
      featureIntro: featureIntroRow?.content_value ?? defaultFeatureIntro,
      connectedWorkspace: connectedWorkspaceRow?.content_value ?? defaultConnectedWorkspace,
      benefits: benefitsRow?.content_value ?? [
        'Reduce manual intern management overhead',
        'Centralize task, attendance, and performance data',
      ],
      features: features.map((feature) => ({
        id: feature.id,
        title: feature.title,
        description: feature.description,
        imageUrl: feature.image_url,
        iconName: feature.icon_name,
        orderIndex: feature.order_index,
      })),
      media: media.map((asset) => ({
        id: asset.id,
        name: asset.name,
        altText: asset.alt_text,
        fileUrl: asset.file_url,
        mimeType: asset.mime_type,
        sectionKey: asset.section_key,
        status: asset.status,
      })),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch landing page content' });
  }
});

router.get('/public/legal/:document', async (req: Request, res: Response) => {
  const sectionKeys: Record<string, string> = {
    'privacy-policy': 'privacy_policy',
    terms: 'terms_of_service',
  };
  const sectionKey = sectionKeys[req.params.document];

  if (!sectionKey) {
    res.status(404).json({ error: 'Legal document not found' });
    return;
  }

  try {
    const document = await queryOne<LandingPageContentRow & {
      section_name: string;
      updated_at: string;
    }>(
      `SELECT section_name, content_value, updated_at
       FROM landing_page_content
       WHERE section_key = $1 AND status = 'PUBLISHED'
       LIMIT 1`,
      [sectionKey]
    );

    if (!document) {
      res.status(404).json({ error: 'This legal document has not been published' });
      return;
    }

    res.json(document);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch legal document' });
  }
});

router.get('/admin', authenticate, requirePlatformAdmin, async (_req: Request, res: Response) => {
  try {
    const content = await query(
      `SELECT section_key, section_name, content_value, status, updated_at FROM landing_page_content ORDER BY section_name ASC`
    );
    const features = await query(
      `SELECT id, title, description, image_url, icon_name, order_index, status FROM landing_page_features ORDER BY order_index ASC, created_at ASC`
    );
    res.json({ content, features });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch CMS content' });
  }
});

router.post('/admin/content', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const { sectionKey, sectionName, contentValue, status = 'DRAFT' } = req.body;
    if (!sectionKey || !contentValue) {
      res.status(400).json({ error: 'sectionKey and contentValue are required' });
      return;
    }

    const result = await query(
      `INSERT INTO landing_page_content (section_key, section_name, content_value, status, updated_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (section_key) DO UPDATE SET
         section_name = EXCLUDED.section_name,
         content_value = EXCLUDED.content_value,
         status = EXCLUDED.status,
         updated_at = NOW()
       RETURNING section_key, section_name, content_value, status, updated_at`,
      [sectionKey, sectionName || sectionKey, JSON.stringify(contentValue), status]
    );

    res.status(201).json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save CMS content' });
  }
});

router.patch('/admin/content/:sectionKey/status', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const { status } = req.body;
    if (!status) {
      res.status(400).json({ error: 'status is required' });
      return;
    }

    const result = await query(
      `UPDATE landing_page_content
       SET status = $1, updated_at = NOW()
       WHERE section_key = $2
       RETURNING section_key, section_name, content_value, status, updated_at`,
      [status, req.params.sectionKey]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Content section not found' });
      return;
    }

    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update content status' });
  }
});

router.delete('/admin/content/:sectionKey', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(
      `DELETE FROM landing_page_content WHERE section_key = $1 RETURNING section_key`,
      [req.params.sectionKey]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Content section not found' });
      return;
    }

    res.json({ message: 'Content section deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete content section' });
  }
});

router.post('/admin/features', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const { title, description, imageUrl, iconName, orderIndex = 0, status = 'DRAFT' } = req.body;
    if (!title) {
      res.status(400).json({ error: 'title is required' });
      return;
    }

    const result = await query(
      `INSERT INTO landing_page_features (title, description, image_url, icon_name, order_index, status, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       RETURNING id, title, description, image_url, icon_name, order_index, status`,
      [title, description || null, imageUrl || null, iconName || null, orderIndex, status]
    );

    res.status(201).json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to create feature' });
  }
});

router.put('/admin/features/:id', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const { title, description, imageUrl, iconName, orderIndex, status } = req.body;
    const result = await query(
      `UPDATE landing_page_features
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           image_url = COALESCE($3, image_url),
           icon_name = COALESCE($4, icon_name),
           order_index = COALESCE($5, order_index),
           status = COALESCE($6, status),
           updated_at = NOW()
       WHERE id = $7
       RETURNING id, title, description, image_url, icon_name, order_index, status`,
      [title || null, description || null, imageUrl || null, iconName || null, orderIndex ?? null, status || null, req.params.id]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Feature not found' });
      return;
    }

    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update feature' });
  }
});

router.patch('/admin/features/:id/status', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const { status } = req.body;
    if (!status) {
      res.status(400).json({ error: 'status is required' });
      return;
    }

    const result = await query(
      `UPDATE landing_page_features SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, title, description, image_url, icon_name, order_index, status`,
      [status, req.params.id]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Feature not found' });
      return;
    }

    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update feature status' });
  }
});

router.delete('/admin/features/:id', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(
      `DELETE FROM landing_page_features WHERE id = $1 RETURNING id`,
      [req.params.id]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Feature not found' });
      return;
    }

    res.json({ message: 'Feature deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete feature' });
  }
});

router.get('/admin/media', authenticate, requirePlatformAdmin, async (_req: Request, res: Response) => {
  try {
    const media = await query(
      `SELECT id, name, alt_text, file_url, mime_type, section_key, status, created_at, updated_at FROM landing_page_media ORDER BY created_at DESC`
    );
    res.json(media);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to fetch media library' });
  }
});

router.post('/admin/media', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const { name, fileUrl, mimeType, sectionKey, status = 'PUBLISHED' } = req.body;
    if (!name || !fileUrl) {
      res.status(400).json({ error: 'name and fileUrl are required' });
      return;
    }

    const result = await query(
      `INSERT INTO landing_page_media (name, alt_text, file_url, mime_type, section_key, status, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       RETURNING id, name, alt_text, file_url, mime_type, section_key, status, created_at, updated_at`,
      [name, name, fileUrl, mimeType || null, sectionKey || null, status]
    );

    res.status(201).json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to save media' });
  }
});

router.patch('/admin/media/:id/status', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const { status } = req.body;
    if (!status) {
      res.status(400).json({ error: 'status is required' });
      return;
    }

    const result = await query(
      `UPDATE landing_page_media SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING id, name, alt_text, file_url, mime_type, section_key, status`,
      [status, req.params.id]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Media asset not found' });
      return;
    }

    res.json(result[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update media status' });
  }
});

router.delete('/admin/media/:id', authenticate, requirePlatformAdmin, async (req: Request, res: Response) => {
  try {
    const result = await query(
      `DELETE FROM landing_page_media WHERE id = $1 RETURNING id`,
      [req.params.id]
    );

    if (!result[0]) {
      res.status(404).json({ error: 'Media asset not found' });
      return;
    }

    res.json({ message: 'Media asset deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to delete media asset' });
  }
});

export default router;
