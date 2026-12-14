import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '@/data/types';
import { formatCost } from '@/lib/format';
import { describeEntry } from './describe';

const entry = (details: Record<string, unknown>): ActivityEntry => ({
  id: 1, occurredAt: '2027-01-01T00:00:00.000Z', actorId: null, actorLabel: 'Admin', source: 'user', action: 'maintenance', entityType: 'item', entityId: 'i-1',
  entityLabel: 'iPhone 14 (SAMPLE1)', companyId: 'co-1', employeeId: null, changes: null, details, batchId: null,
});

describe('the cost of a maintenance quotation', () => {
  it('is written with its currency, the Saudi riyal', () => {
    expect(formatCost(450)).toBe('450 SAR');
    expect(formatCost(1250.5)).toBe('1,250.5 SAR');
    expect(formatCost(0)).toBe('0 SAR');
  });

  it('carries the currency in the activity log, where the item history comes from', () => {
    expect(describeEntry(entry({ step: 'quotation', repair_place: 'Fix Corner', cost: 620.5 }))).toBe('recorded a quotation for iPhone 14 (SAMPLE1): Fix Corner, cost 620.5 SAR');
    expect(describeEntry(entry({ step: 'quotation', repair_place: 'Fix Corner', cost: '380.00' }))).toBe('recorded a quotation for iPhone 14 (SAMPLE1): Fix Corner, cost 380 SAR');
  });
});
