import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGeography } from '../src/audience.js';
import { buildApp } from '../src/app.js';
import type { AppConfig } from '../src/config.js';
import type { ProductDatabase } from '../src/db/client.js';
import type { ProductNotifier } from '../src/notifications/telegram.js';

const config: AppConfig = {
  nodeEnv: 'test',
  port: 3000,
  host: '127.0.0.1',
  databaseUrl: 'postgresql://unused',
  appOrigins: ['https://needlepointmaker.com'],
  dataRetentionDays: 365,
  reportToken: 'test-report-token-with-more-than-32-characters',
  logLevel: 'silent'
};

function createDatabase(): ProductDatabase {
  return {
    dashboardSessions: { create: vi.fn(), isActive: vi.fn(), revoke: vi.fn() },
    check: vi.fn(async () => undefined),
    insertAnalyticsEvents: vi.fn(async () => undefined),
    insertIntent: vi.fn(async () => undefined),
    insertFeedback: vi.fn(async () => undefined),
    getVisitorActivity: vi.fn(async () => ({
      conversions: 1,
      exports: 1,
      progressMarks: 0,
      sessions: 1
    })),
    getProductSummary: vi.fn(async (since) => ({
      since: since.toISOString(),
      events: [{ name: 'conversion_completed', count: 2 }],
      intent: [],
      feedback: [],
      acquisition: [
        { landingPage: '/', sessions: 3, convertedSessions: 2, exportedSessions: 1 }
      ],
      exports: [{ exportType: 'grid_png', count: 1 }],
      devices: [{ deviceClass: 'phone', sessions: 2 }],
      outcomes: [{ response: 'yes', reason: null, count: 1 }]
    })),
    deleteProductDataBefore: vi.fn(async () => 0)
  };
}

function createNotifier(): ProductNotifier {
  return {
    notifyFeedback: vi.fn(async () => undefined),
    notifyIntent: vi.fn(async () => undefined),
    notifyAnalyticsEvent: vi.fn(async () => undefined)
  };
}

const apps: ReturnType<typeof buildApp>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('product measurement routes', () => {
  it('accepts an allow-listed event batch', async () => {
    const database = createDatabase();
    const app = buildApp({ config, database, logger: false });
    apps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/events/batch',
      payload: {
        anonymousId: randomUUID(),
        sessionId: randomUUID(),
        events: [
          {
            eventId: randomUUID(),
            projectId: '123456789',
            eventName: 'conversion_completed',
            path: '/',
            properties: {
              mesh: 18,
              widthStitches: 72,
              heightStitches: 72,
              maxColors: 20,
              unitMode: 'inches',
              isEdit: false,
              colorCount: 18,
              durationBucket: '1_to_3s'
            },
            occurredAt: new Date().toISOString()
          }
        ]
      }
    });

    expect(response.statusCode).toBe(202);
    expect(database.insertAnalyticsEvents).toHaveBeenCalledOnce();
  });

  it('accepts a palette color change event without recording the colors', async () => {
    const database = createDatabase();
    const app = buildApp({ config, database, logger: false });
    apps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/events/batch',
      payload: {
        anonymousId: randomUUID(),
        sessionId: randomUUID(),
        events: [
          {
            eventId: randomUUID(),
            projectId: '123456789',
            eventName: 'palette_color_changed',
            path: '/',
            properties: { source: 'legend' },
            occurredAt: new Date().toISOString()
          }
        ]
      }
    });

    expect(response.statusCode).toBe(202);
    expect(database.insertAnalyticsEvents).toHaveBeenCalledWith([
      expect.objectContaining({
        eventName: 'palette_color_changed',
        properties: { source: 'legend' }
      })
    ]);
  });

  it('rejects unknown properties that could leak photo data', async () => {
    const database = createDatabase();
    const app = buildApp({ config, database, logger: false });
    apps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/events/batch',
      payload: {
        anonymousId: randomUUID(),
        sessionId: randomUUID(),
        events: [
          {
            eventId: randomUUID(),
            eventName: 'image_selected',
            path: '/',
            properties: {
              fileType: 'jpeg',
              megapixelsBucket: '1_to_5',
              filename: 'private-family-photo.jpg'
            },
            occurredAt: new Date().toISOString()
          }
        ]
      }
    });

    expect(response.statusCode).toBe(400);
    expect(database.insertAnalyticsEvents).not.toHaveBeenCalled();
  });

  it('notifies for conversions, exports, stitch tracking, and readiness answers', async () => {
    const database = createDatabase();
    const notifier = createNotifier();
    const app = buildApp({ config, database, notifier, logger: false });
    apps.push(app);
    const anonymousId = randomUUID();

    const response = await app.inject({
      method: 'POST',
      url: '/v1/events/batch',
      payload: {
        anonymousId,
        sessionId: randomUUID(),
        events: [
          {
            eventId: randomUUID(),
            eventName: 'image_selected',
            path: '/',
            properties: {
              fileType: 'jpeg',
              megapixelsBucket: '1_to_5'
            },
            occurredAt: new Date().toISOString()
          },
          {
            eventId: randomUUID(),
            eventName: 'conversion_completed',
            path: '/',
            properties: {
              mesh: 18,
              widthStitches: 72,
              heightStitches: 72,
              maxColors: 32,
              unitMode: 'inches',
              isEdit: false,
              colorCount: 24,
              durationBucket: '1_to_3s'
            },
            occurredAt: new Date().toISOString()
          },
          {
            eventId: randomUUID(),
            eventName: 'export_clicked',
            path: '/',
            properties: { exportType: 'grid_png' },
            occurredAt: new Date().toISOString()
          },
          {
            eventId: randomUUID(),
            eventName: 'progress_marked',
            path: '/',
            properties: { completedPercentBucket: '50_to_74' },
            occurredAt: new Date().toISOString()
          },
          {
            eventId: randomUUID(),
            projectId: '123456789',
            eventName: 'outcome_prompt_responded',
            path: '/',
            properties: {
              promptKey: 'post_export_ready',
              response: 'yes'
            },
            occurredAt: new Date().toISOString()
          }
        ]
      }
    });

    expect(response.statusCode).toBe(202);
    await vi.waitFor(() => {
      expect(database.getVisitorActivity).toHaveBeenCalledWith(anonymousId);
      expect(notifier.notifyAnalyticsEvent).toHaveBeenCalledTimes(4);
    });
    expect(notifier.notifyAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: 'conversion_completed' }),
      expect.objectContaining({ conversions: 1 })
    );
    expect(notifier.notifyAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: 'export_clicked' }),
      expect.any(Object)
    );
    expect(notifier.notifyAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: 'progress_marked' }),
      expect.any(Object)
    );
    expect(notifier.notifyAnalyticsEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventName: 'outcome_prompt_responded' }),
      expect.any(Object)
    );
    expect(notifier.notifyAnalyticsEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ eventName: 'image_selected' }),
      expect.anything()
    );
  });

  it('accepts text/plain batches sent during page unload', async () => {
    const database = createDatabase();
    const app = buildApp({ config, database, logger: false });
    apps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/events/batch',
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      payload: JSON.stringify({
        anonymousId: randomUUID(),
        sessionId: randomUUID(),
        events: [
          {
            eventId: randomUUID(),
            eventName: 'page_view',
            path: '/',
            properties: { landingPage: '/', deviceClass: 'phone' },
            occurredAt: new Date().toISOString()
          }
        ]
      })
    });

    expect(response.statusCode).toBe(202);
    expect(database.insertAnalyticsEvents).toHaveBeenCalledOnce();
  });

  it('stores feedback consent independently from the message', async () => {
    const database = createDatabase();
    const notifier = createNotifier();
    const app = buildApp({ config, database, notifier, logger: false });
    apps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/feedback',
      payload: {
        anonymousId: randomUUID(),
        feedbackType: 'general',
        sentiment: 'positive',
        reasons: [],
        message: 'This made my first canvas much easier.',
        email: 'maker@example.com',
        followUpConsent: false,
        website: ''
      }
    });

    expect(response.statusCode).toBe(202);
    expect(database.insertFeedback).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'maker@example.com',
        followUpConsent: false
      })
    );
    await vi.waitFor(() => {
      expect(notifier.notifyFeedback).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'This made my first canvas much easier.',
          email: 'maker@example.com'
        }),
        expect.objectContaining({ conversions: 1 })
      );
    });
  });

  it('notifies for every submitted feature answer', async () => {
    const database = createDatabase();
    const notifier = createNotifier();
    const app = buildApp({ config, database, notifier, logger: false });
    apps.push(app);

    const standardResponse = await app.inject({
      method: 'POST',
      url: '/v1/intent',
      payload: {
        anonymousId: randomUUID(),
        promptKey: 'post_conversion_features',
        selectedOption: 'printable_pdf',
        website: ''
      }
    });
    const customResponse = await app.inject({
      method: 'POST',
      url: '/v1/intent',
      payload: {
        anonymousId: randomUUID(),
        promptKey: 'post_conversion_features',
        selectedOption: 'other',
        optionalComment: 'A custom thread palette',
        website: ''
      }
    });

    expect(standardResponse.statusCode).toBe(202);
    expect(customResponse.statusCode).toBe(202);
    await vi.waitFor(() => {
      expect(notifier.notifyIntent).toHaveBeenCalledTimes(2);
    });
    expect(notifier.notifyIntent).toHaveBeenCalledWith(
      expect.objectContaining({ selectedOption: 'printable_pdf' }),
      expect.any(Object)
    );
    expect(notifier.notifyIntent).toHaveBeenCalledWith(
      expect.objectContaining({ optionalComment: 'A custom thread palette' }),
      expect.any(Object)
    );
  });

  it('protects the aggregate report with a bearer token', async () => {
    const database = createDatabase();
    const app = buildApp({ config, database, logger: false });
    apps.push(app);

    const unauthorized = await app.inject({
      method: 'GET',
      url: '/v1/reports/summary?days=30'
    });
    const authorized = await app.inject({
      method: 'GET',
      url: '/v1/reports/summary?days=30',
      headers: { authorization: `Bearer ${config.reportToken}` }
    });

    expect(unauthorized.statusCode).toBe(401);
    expect(authorized.statusCode).toBe(200);
    expect(authorized.json().events).toEqual([
      { name: 'conversion_completed', count: 2 }
    ]);
    expect(authorized.json().acquisition).toEqual([
      { landingPage: '/', sessions: 3, convertedSessions: 2, exportedSessions: 1 }
    ]);
    expect(authorized.json().exports).toEqual([{ exportType: 'grid_png', count: 1 }]);
    expect(authorized.json().devices).toEqual([{ deviceClass: 'phone', sessions: 2 }]);
    expect(authorized.json().outcomes).toEqual([{ response: 'yes', reason: null, count: 1 }]);
  });

  it('accepts a shared grid image and a readiness blocker', async () => {
    const database = createDatabase();
    const app = buildApp({ config, database, logger: false });
    apps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/events/batch',
      payload: {
        anonymousId: randomUUID(),
        sessionId: randomUUID(),
        events: [
          {
            eventId: randomUUID(),
            eventName: 'export_clicked',
            path: '/',
            properties: { exportType: 'grid_share' },
            occurredAt: new Date().toISOString()
          },
          {
            eventId: randomUUID(),
            eventName: 'outcome_prompt_responded',
            path: '/',
            properties: {
              promptKey: 'post_export_ready',
              response: 'not_yet',
              reason: 'hard_to_print'
            },
            occurredAt: new Date().toISOString()
          }
        ]
      }
    });

    expect(response.statusCode).toBe(202);
    expect(database.insertAnalyticsEvents).toHaveBeenCalledWith([
      expect.objectContaining({
        eventName: 'export_clicked',
        properties: { exportType: 'grid_share' }
      }),
      expect.objectContaining({
        eventName: 'outcome_prompt_responded',
        properties: {
          promptKey: 'post_export_ready',
          response: 'not_yet',
          reason: 'hard_to_print'
        }
      })
    ]);
  });

  it('stores an optional printable-PDF waitlist email', async () => {
    const database = createDatabase();
    const notifier = createNotifier();
    const app = buildApp({ config, database, notifier, logger: false });
    apps.push(app);

    const response = await app.inject({
      method: 'POST',
      url: '/v1/intent',
      payload: {
        anonymousId: randomUUID(),
        promptKey: 'post_conversion_features',
        selectedOption: 'printable_pdf',
        email: 'maker@example.com',
        website: ''
      }
    });

    expect(response.statusCode).toBe(202);
    expect(database.insertIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        selectedOption: 'printable_pdf',
        email: 'maker@example.com'
      })
    );
  });
});

describe('expanded page-view analytics', () => {
  const origin = 'https://needlepointmaker.com';
  const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const headers = { origin, 'x-real-ip': '8.8.8.8', 'user-agent': ua };
  const url = '/v1/events/batch';
  function setup(expandedAnalytics = true) {
    const database = createDatabase();
    const app = buildApp({ config: { ...config, expandedAnalytics }, database, logger: false });
    apps.push(app);
    const payload = {
      anonymousId: randomUUID(), sessionId: randomUUID(), events: [
        { eventId: randomUUID(), eventName: 'page_view', path: '/',
          properties: { landingPage: '/', deviceClass: 'desktop' }, occurredAt: new Date().toISOString() },
        { eventId: randomUUID(), eventName: 'project_opened', path: '/',
          properties: { source: 'sidebar' }, occurredAt: new Date().toISOString() }
      ]
    };
    return { app, payload, insert: vi.mocked(database.insertAnalyticsEvents) };
  }

  it('enriches current Vercel beacon views without persisting raw IP, UA or precise location', async () => {
    loadGeography();
    const { app, payload, insert } = setup();
    const res = await app.inject({ url, method: 'POST',
      headers: { ...headers, 'content-type': 'text/plain;charset=UTF-8' }, payload: JSON.stringify(payload) });
    expect(res.statusCode).toBe(202);
    const rows = insert.mock.calls[0]![0];
    expect(rows[0]!.properties).toMatchObject({
      hostname: 'needlepointmaker.com', country: 'US', region: expect.any(String), city: expect.any(String),
      device: 'desktop', os: 'macOS', osVersion: '10', browser: 'Chrome', browserVersion: '131', engine: 'Blink'
    });
    expect(rows[1]!.properties).toEqual({ source: 'sidebar' });
    expect(JSON.stringify(rows)).not.toContain(ua);
    expect(JSON.stringify(rows)).not.toContain('8.8.8.8');
    expect(JSON.stringify(rows)).not.toMatch(/latitude|longitude|postcode/);
    expect((await app.inject({url:'/analytics'})).statusCode).toBe(404);
  });

  it('keeps conversion data isolated and accepts preview-compatible campaigns without IP lookup', async () => {
    const { app, payload, insert } = setup();
    Object.assign(payload.events[0]!.properties, { utmTerm: 'mesh', utmContent: 'guide', ref: 'search', scriptVersion: '1.0' });
    const res = await app.inject({url,method:'POST',headers:{origin,'user-agent':ua},payload});
    expect(res.statusCode).toBe(202);
    const properties = insert.mock.calls[0]![0][0]!.properties;
    expect(properties).toMatchObject({utmTerm:'mesh',browser:'Chrome'});
    expect(properties.country).toBeUndefined();
  });

  it('ignores saved files, missing origins and other sites', async () => {
    const { app, payload, insert } = setup();
    payload.events[0]!.path = '/Users/test/Desktop/localfilehtml';
    for (const other of ['null','https://other.example',undefined]) {
      const res = await app.inject({url,method:'POST',headers:other ? { origin:other } : {},payload});
      expect(res.statusCode).toBe(202);
    }
    expect(insert).not.toHaveBeenCalled();
  });

  it('disallows client-supplied audience fields', async () => {
    const { app, payload, insert } = setup();
    Object.assign(payload.events[0]!.properties, { country:'US' });
    expect((await app.inject({url,method:'POST',headers,payload})).statusCode).toBe(400);
    expect(insert).not.toHaveBeenCalled();
  });

  it('keeps unrelated product events in a batch when filtering bots', async () => {
    const { app, payload, insert } = setup();
    await app.inject({url,method:'POST',headers:{origin,'user-agent':'Googlebot/2.1'},payload});
    expect(insert.mock.calls[0]![0].map(row => row.eventName)).toEqual(['project_opened']);
  });

  it('preserves basic events when expansion is switched off', async () => {
    const { app, payload, insert } = setup(false);
    await app.inject({url,method:'POST',headers,payload});
    expect(insert.mock.calls[0]![0][0]!.properties).toEqual(payload.events[0]!.properties);
  });
});
