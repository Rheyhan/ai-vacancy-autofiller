import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_DEFAULT_MODEL,
  GEMINI_ENDPOINT,
  agentDecide,
  cleanGeminiModel,
  defaultConfigFor,
  exact,
  fetchModels,
  isGrounded,
  normalizeProvider,
  normalizeStoredProviders,
  rankOptionsForProfile,
  safeEndpoint,
  suggest,
  testConnection,
} from '../extension/suggest.js';

test('exact matches JSON and plain-text profiles while respecting section exclusions', () => {
  const jsonProfile = JSON.stringify({
    full_name: 'Ada Lovelace',
    email: 'ada@example.com',
    contact: { phone: '+44 20 7946 0958', city: 'London' },
    country: 'United Kingdom',
  });

  assert.equal(exact(jsonProfile, { label: 'Full Name', section: 'Personal Info' }), 'Ada Lovelace');
  assert.equal(exact(jsonProfile, { label: 'Phone Number', section: 'Contact' }), '+44 20 7946 0958');
  assert.equal(exact(jsonProfile, { label: 'City', section: 'Work Experience' }), undefined);
  assert.equal(
    exact(jsonProfile, { label: 'Country', section: '', options: ['United States', 'United Kingdom'] }),
    'United Kingdom'
  );
  assert.equal(
    exact(jsonProfile, { label: 'Country', section: '', options: ['US', 'UK'] }),
    undefined
  );

  const textProfile = 'Ada Lovelace\nada.lovelace@example.com\nCity: London\nLinkedIn: https://www.linkedin.com/in/ada';
  assert.equal(exact(textProfile, { label: 'Alamat Email', section: '' }), 'ada.lovelace@example.com');
  assert.equal(exact(textProfile, { label: 'LinkedIn URL', section: '' }), 'https://www.linkedin.com/in/ada');
});

test('safeEndpoint validates Gemini and Custom endpoints cleanly', () => {
  assert.equal(normalizeProvider('gemini'), 'gemini');
  assert.equal(normalizeProvider('custom'), 'custom');
  assert.equal(normalizeProvider('openai'), 'custom');

  assert.deepEqual(defaultConfigFor('gemini'), {
    endpoint: GEMINI_ENDPOINT,
    model: GEMINI_DEFAULT_MODEL,
    apiKey: '',
  });
  assert.deepEqual(defaultConfigFor('custom'), {
    endpoint: '',
    model: '',
    apiKey: '',
  });

  const separated = normalizeStoredProviders({
    activeProvider: 'custom',
    providerConfigs: {
      gemini: { endpoint: GEMINI_ENDPOINT, model: 'gemini-3.8-flash', apiKey: 'gem-secret' },
      custom: { endpoint: 'https://api.example.com/v1', model: 'llama-3.3', apiKey: 'cust-secret' },
    },
  });
  assert.equal(separated.activeProvider, 'custom');
  assert.equal(separated.providerConfigs.gemini.apiKey, 'gem-secret');
  assert.equal(separated.providerConfigs.custom.apiKey, 'cust-secret');
  assert.notEqual(separated.providerConfigs.gemini.model, separated.providerConfigs.custom.model);

  const migrated = normalizeStoredProviders({
    providerSettings: {
      provider: 'gemini',
      endpoint: GEMINI_ENDPOINT,
      model: 'gemini-3.8-flash',
      apiKey: 'gem-only',
    },
  });
  assert.equal(migrated.activeProvider, 'gemini');
  assert.equal(migrated.providerConfigs.gemini.apiKey, 'gem-only');
  assert.equal(migrated.providerConfigs.custom.apiKey, '');
  assert.equal(migrated.providerConfigs.custom.model, '');

  assert.equal(safeEndpoint(GEMINI_ENDPOINT, 'gemini'), GEMINI_ENDPOINT);
  assert.equal(
    safeEndpoint('https://generativelanguage.googleapis.com/v1beta/models/generateContent', 'gemini'),
    GEMINI_ENDPOINT
  );
  assert.throws(() => safeEndpoint('https://api.example.com/v1', 'gemini'), /Invalid Gemini endpoint/);

  assert.equal(safeEndpoint('https://api.example.com/v1', 'custom'), 'https://api.example.com/v1');
  assert.equal(safeEndpoint('https://api.example.com/v1/', 'custom'), 'https://api.example.com/v1');
  assert.equal(safeEndpoint('https://localhost:8443/v1', 'custom'), 'https://localhost:8443/v1');
  assert.throws(() => safeEndpoint('http://api.example.com/v1', 'custom'), /HTTPS/);
  assert.throws(() => safeEndpoint('https://user:pass@api.example.com/v1', 'custom'), /HTTPS/);
  assert.throws(() => safeEndpoint('https://api.example.com/v1?foo=bar', 'custom'), /HTTPS/);
  assert.throws(() => safeEndpoint('https://api.example.com/v2', 'custom'), /\/v1/);
  assert.throws(() => safeEndpoint('https://generativelanguage.googleapis.com/v1', 'custom'), /Custom endpoint/);
  assert.equal(cleanGeminiModel('models/gemini-3.8-flash'), 'gemini-3.8-flash');
});

test('isGrounded enforces fact and derived rules and rejects invented/sensitive outputs', () => {
  const profile = JSON.stringify({
    full_name: 'Ada Lovelace',
    city: 'London',
    skills: ['Go', 'PostgreSQL', 'Kubernetes'],
    notice_period: 'one month',
  });

  assert.equal(isGrounded(profile, 'Ada Lovelace', 'fact'), true);
  assert.equal(isGrounded(profile, 'ada lovelace', 'fact'), true);
  assert.equal(isGrounded(profile, 'Ada', 'derived'), true);
  assert.equal(isGrounded(profile, 'Go, PostgreSQL, Kubernetes', 'derived'), true);

  assert.equal(isGrounded(profile, 'Yes', 'fact'), false);
  assert.equal(isGrounded(profile, 'No', 'derived'), false);
  assert.equal(isGrounded(profile, 'on', 'fact'), false);
  assert.equal(isGrounded(profile, '123456789012345', 'fact'), false);
  assert.equal(isGrounded(profile + ' ' + 'a'.repeat(2001), 'a'.repeat(2001), 'fact'), false);

  // Closed-option fields allow canonical form options across languages
  assert.equal(
    isGrounded(profile, 'Yes / Ya', 'derived', { options: ['Yes / Ya', 'No / Tidak'] }),
    true
  );

  // rankOptionsForProfile prioritizes matching cities out of large dropdowns
  const bigList = Array.from({ length: 100 }, (_, i) => `City ${i}`).concat(['Kota Bandung', 'DKI Jakarta']);
  const ranked = rankOptionsForProfile(bigList, 'Lives in Bandung, Indonesia', 10);
  assert.equal(ranked[0], 'Kota Bandung');
});

test('fetchModels retrieves and filters Gemini and Custom endpoint models', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      if (url.startsWith(GEMINI_ENDPOINT)) {
        assert.equal(init.headers['x-goog-api-key'], 'g-key');
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/embedding-001', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
            ],
          }),
          { status: 200 }
        );
      }
      assert.equal(url, 'https://api.example.com/v1/models');
      assert.equal(init.headers.Authorization, 'Bearer c-key');
      return new Response(
        JSON.stringify({ data: [{ id: 'model-b' }, { id: 'model-a' }] }),
        { status: 200 }
      );
    };

    const gModels = await fetchModels({ provider: 'gemini', endpoint: GEMINI_ENDPOINT, apiKey: 'g-key' });
    assert.deepEqual(gModels, [{ id: 'gemini-3.8-flash', label: 'gemini-3.8-flash (Gemini 3.8 Flash)' }]);

    const cModels = await fetchModels({ provider: 'custom', endpoint: 'https://api.example.com/v1', apiKey: 'c-key' });
    assert.deepEqual(cModels, [
      { id: 'model-a', label: 'model-a' },
      { id: 'model-b', label: 'model-b' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('testConnection verifies Gemini and Custom endpoints and reports failures', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      if (url.includes('generativelanguage.googleapis.com')) {
        assert.equal(url, `${GEMINI_ENDPOINT}/models/${GEMINI_DEFAULT_MODEL}:generateContent`);
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status: 200 });
      }
      if (init.headers.Authorization === 'Bearer bad-key') {
        return new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), { status: 200 });
    };

    const gRes = await testConnection({
      provider: 'gemini',
      endpoint: GEMINI_ENDPOINT,
      model: `models/${GEMINI_DEFAULT_MODEL}`,
      apiKey: 'g-key',
    });
    assert.equal(gRes.ok, true);
    assert.equal(gRes.model, GEMINI_DEFAULT_MODEL);

    const cRes = await testConnection({
      provider: 'custom',
      endpoint: 'https://api.example.com/v1',
      model: 'my-model',
      apiKey: 'c-key',
    });
    assert.equal(cRes.ok, true);

    await assert.rejects(
      () =>
        testConnection({
          provider: 'custom',
          endpoint: 'https://api.example.com/v1',
          model: 'my-model',
          apiKey: 'bad-key',
        }),
      /HTTP 401.*Invalid API key/
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('suggest calls Gemini endpoint and filters ungrounded or invalid-option answers', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedInit = null;

  globalThis.fetch = async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    answers: [
                      { id: 0, value: 'Ada', kind: 'derived' },
                      { id: 1, value: 'London', kind: 'fact' },
                      { id: 2, value: 'United Kingdom', kind: 'fact' },
                      { id: 3, value: 'Yes', kind: 'fact' },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const profile = 'Full name: Ada Lovelace\nCity: London\nCountry: United Kingdom';
    const fields = [
      { id: 0, label: 'Given Name', section: 'My Information', hint: '', type: 'text' },
      { id: 1, label: 'City', section: 'Address', hint: '', type: 'text' },
      { id: 2, label: 'Country', section: 'Address', hint: '', type: 'select-one', options: ['United States', 'Canada'] },
      { id: 3, label: 'Require Visa?', section: '', hint: '', type: 'text' },
    ];

    const out = await suggest(
      {
        provider: 'gemini',
        endpoint: GEMINI_ENDPOINT,
        model: GEMINI_DEFAULT_MODEL,
        apiKey: 'test-key',
      },
      profile,
      fields
    );

    assert.equal(
      capturedUrl,
      `${GEMINI_ENDPOINT}/models/${GEMINI_DEFAULT_MODEL}:generateContent`
    );
    assert.equal(capturedInit.headers['x-goog-api-key'], 'test-key');
    const body = JSON.parse(capturedInit.body);
    assert.equal(body.generationConfig.responseSchema.type, 'OBJECT');
    assert.equal('additionalProperties' in body.generationConfig.responseSchema, false);

    assert.deepEqual(out, {
      0: { value: 'Ada', source: 'AI derived' },
      1: { value: 'London', source: 'AI' },
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('suggest calls Custom endpoint with isolated system and user messages', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedInit = null;

  globalThis.fetch = async (url, init) => {
    capturedUrl = url;
    capturedInit = init;
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                answers: [{ id: 10, value: 'Senior Engineer', kind: 'fact' }],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  try {
    const profile = JSON.stringify({
      experience: [{ company: 'Example Ltd', title: 'Senior Engineer' }],
    });
    const fields = [
      { id: 10, label: 'Job Title', section: 'Work Experience #1', hint: '', type: 'text' },
    ];

    const out = await suggest(
      {
        provider: 'custom',
        endpoint: 'https://api.example.com/v1',
        model: 'custom-model',
        apiKey: 'sk-test',
      },
      profile,
      fields
    );

    assert.equal(capturedUrl, 'https://api.example.com/v1/chat/completions');
    assert.equal(capturedInit.headers.Authorization, 'Bearer sk-test');
    const body = JSON.parse(capturedInit.body);
    assert.equal(body.messages.length, 2);
    assert.equal(body.messages[0].role, 'system');
    assert.equal(body.messages[1].role, 'user');
    assert.match(body.messages[1].content, /^DATA:\n/);

    assert.deepEqual(out, {
      10: { value: 'Senior Engineer', source: 'AI' },
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('suggest batches large forms (>18 fields) and reports progress', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = async (_url, init) => {
    calls++;
    const reqBody = JSON.parse(init.body);
    const dataPacket = JSON.parse(reqBody.messages[1].content.replace(/^DATA:\n/, ''));
    const answers = dataPacket.fields.map(f => ({ id: f.id, value: 'London', kind: 'fact' }));
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify({ answers }) } }] }),
      { status: 200 }
    );
  };

  try {
    const fields = Array.from({ length: 25 }, (_, i) => ({
      id: i,
      label: `City ${i}`,
      section: '',
      hint: '',
      type: 'text',
    }));
    const progress = [];
    const out = await suggest(
      { provider: 'custom', endpoint: 'https://api.example.com/v1', model: 'm', apiKey: 'k' },
      'City: London',
      fields,
      (done, total) => progress.push([done, total])
    );

    assert.equal(calls, 2);
    assert.deepEqual(progress, [[18, 25], [25, 25]]);
    assert.equal(Object.keys(out).length, 25);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('agentDecide returns grounded fill and safe click actions while rejecting invalid IDs', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                actions: [
                  { action: 'fill', id: 0, value: 'Indonesia', kind: 'fact' },
                  { action: 'fill', id: 1, value: 'Hallucinated', kind: 'fact' },
                  { action: 'click', id: 5 },
                  { action: 'click', id: 999 },
                ],
                done: false,
                note: 'Filled country and opened education',
              }),
            },
          },
        ],
      }),
      { status: 200 }
    );

  try {
    const decision = await agentDecide(
      { provider: 'custom', endpoint: 'https://api.example.com/v1', model: 'm', apiKey: 'k' },
      'Country: Indonesia\nEducation: ITB',
      {
        host: 'jobs.test',
        title: 'Apply',
        fields: [
          { id: 0, label: 'Country', section: '', hint: '', type: 'custom-select' },
          { id: 1, label: 'City', section: '', hint: '', type: 'text' },
        ],
        buttons: [{ id: 5, label: 'Add Education', section: '', type: 'button' }],
        openOptions: [],
      },
      []
    );

    assert.equal(decision.done, false);
    assert.deepEqual(decision.actions, [
      { action: 'fill', id: 0, value: 'Indonesia', label: 'Country', section: '', source: 'AI' },
      { action: 'click', id: 5, label: 'Add Education', targetType: 'button' },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
