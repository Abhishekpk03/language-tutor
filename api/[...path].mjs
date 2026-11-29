let cachedHandler;
let initializationPromise;

function unconfiguredRepository(AppError) {
  const unavailable = () => {
    throw new AppError(
      503,
      'DATABASE_NOT_CONFIGURED',
      'Configure SUPABASE_DB_URL in Vercel environment variables to enable database persistence.'
    );
  };
  return new Proxy(
    {
      guide: new Proxy({}, { get: () => unavailable }),
      close: async () => {},
    },
    {
      get(target, prop) {
        if (prop in target) return target[prop];
        return unavailable;
      },
    }
  );
}

async function getHandler() {
  if (cachedHandler) return cachedHandler;
  if (!initializationPromise) {
    initializationPromise = (async () => {
      const [
        { config },
        { AppError },
        { AIService },
        { SpeechService },
        { TranslationService },
        { OCRService },
        { AgentOrchestrator },
        { createRequestHandler },
      ] = await Promise.all([
        import('../server/config.mjs'),
        import('../server/errors.mjs'),
        import('../server/ai/providers.mjs'),
        import('../server/ai/speech.mjs'),
        import('../server/ai/translation.mjs'),
        import('../server/ai/ocr.mjs'),
        import('../server/agents/orchestrator.mjs'),
        import('../server/app.mjs'),
      ]);

      let repository;
      if (config.supabase.url) {
        const { connectPostgres } = await import('../server/postgres.mjs');
        repository = connectPostgres(config.supabase);
      } else if (process.env.VERCEL) {
        repository = unconfiguredRepository(AppError);
      } else {
        const { Repository } = await import('../server/database.mjs');
        repository = new Repository(config.databasePath);
      }

      const ai = new AIService(config.ai);
      const speech = new SpeechService(config.speech);
      const translation = new TranslationService(config.translation);
      const ocr = new OCRService(config.ocr);
      const orchestrator = new AgentOrchestrator({ repository, ai, speech, translation, ocr });

      cachedHandler = createRequestHandler({
        config,
        repository,
        ai,
        speech,
        translation,
        ocr,
        orchestrator,
      });
      return cachedHandler;
    })().catch(error => {
      initializationPromise = null;
      throw error;
    });
  }
  return initializationPromise;
}

export default async function handler(req, res) {
  try {
    const handleRequest = await getHandler();
    await handleRequest(req, res);
  } catch (error) {
    console.error('Vercel API handler failed:', error?.code || error?.name || 'Error', error?.message || '');
    if (!res.headersSent && !res.destroyed) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed. Please try again.' } }));
    }
  }
}
