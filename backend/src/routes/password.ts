import { Router, Request, Response } from 'express';
import Joi from 'joi';
import jwt from 'jsonwebtoken';
import { queryOne, query, tenantTable } from '../db';
import { hashPassword, comparePassword, generateTempPassword } from '../utils/password';
import { authenticate } from '../middleware/auth';
import { Company } from '../types';

const router = Router();

const forgotPasswordSchema = Joi.object({
  companyDomain: Joi.string().required(),
  loginId: Joi.string().required(),
});

const resetPasswordSchema = Joi.object({
  currentPassword: Joi.string().allow('').optional(),
  newPassword: Joi.string().min(8).required(),
});

const setPasswordSchema = Joi.object({
  password: Joi.string().min(8).required(),
});

router.post('/forgot', async (req: Request, res: Response) => {
  try {
    const { error, value } = forgotPasswordSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const company = await queryOne<Company>(
      'SELECT * FROM companies WHERE domain = $1',
      [value.companyDomain.toLowerCase()]
    );

    if (!company) {
      res.status(404).json({ error: 'Company not found' });
      return;
    }

    const schema = company.schema_name;
    const user = await queryOne<Record<string, unknown>>(
      `SELECT id, email, employee_id, intern_id FROM ${tenantTable(schema, 'users')} WHERE (email = $1 OR employee_id = $1 OR intern_id = $1) AND is_active = true`,
      [value.loginId]
    );

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const temporaryPassword = generateTempPassword(12);
    const passwordHash = await hashPassword(temporaryPassword);

    await query(
      `UPDATE ${tenantTable(schema, 'users')} SET password_hash = $1, must_change_password = true WHERE id = $2`,
      [passwordHash, user.id]
    );

    res.json({
      message: 'Password reset successfully',
      temporaryPassword,
      user: {
        id: user.id,
        email: user.email,
        employeeId: user.employee_id,
        internId: user.intern_id,
      },
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

router.patch('/profile', authenticate, async (req: Request, res: Response) => {
  try {
    const { error, value } = resetPasswordSchema.validate(req.body);
    if (error) {
      res.status(400).json({ error: error.details[0].message });
      return;
    }

    const schema = req.tenantSchema!;
    const userId = req.user!.userId;

    const user = await queryOne<Record<string, unknown>>(
      `SELECT password_hash, must_change_password FROM ${tenantTable(schema, 'users')} WHERE id = $1 AND is_active = true`,
      [userId]
    );

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    const forcedChange = req.user?.passwordChangeRequired === true && user.must_change_password === true;
    if (!forcedChange && !value.currentPassword) {
      res.status(400).json({ error: 'Current password is required.' });
      return;
    }
    const valid = forcedChange || await comparePassword(value.currentPassword || '', user.password_hash as string);
    if (!valid) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }

    const passwordHash = await hashPassword(value.newPassword);
    await query(
      `UPDATE ${tenantTable(schema, 'users')} SET password_hash = $1, must_change_password = false WHERE id = $2`,
      [passwordHash, userId]
    );

    const token = jwt.sign(
      {
        userId: req.user!.userId,
        companyId: req.user!.companyId,
        schemaName: req.user!.schemaName,
        companyCode: req.user!.companyCode,
        domain: req.user!.domain,
        role: req.user!.role,
        email: req.user!.email,
        internId: req.user!.internId,
        permissions: req.user!.permissions,
        sessionId: req.user!.sessionId,
        passwordChangeRequired: false,
      },
      process.env.JWT_SECRET || 'dev-secret',
      { expiresIn: '24h' }
    );
    res.json({ message: 'Password updated successfully', token });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to update password' });
  }
});

export default router;
