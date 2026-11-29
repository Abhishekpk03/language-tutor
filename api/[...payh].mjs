import { config as appConfig } from '../server/config.mjs';
import { Repository } from '../server/database.mjs';
import { AIService } from '../server/ai/providers.mjs';
import { SpeechService } from '../server/ai/speech.mjs';
import { AgentOrchestrator } from '../server/agents/orchestrator.mjs';
import { createApplication } from '../server/app.mjs';
import { TranslationService } from '../server/ai/translation.mjs';
import { OCRService } from '../server/ai/ocr.mjs';

export const config = {
  api: {
    bodyParser: false
  }
};

let applicationPromise;

async function getApplication() {
  if (!applicationPromise) {
    applicationPromise = (async () => {
      let repository;

      try {
        repository = appConfig.supabase.url
          ? (await import('../server/postgres.mjs'))
              .connectPostgres(appConfig.supabase)
          : new Repository(appConfig.databasePath);

        await repository.recoverInterruptedRuns();

        const ai = new AIService(appConfig.ai);
        const speech = new SpeechService(appConfig.speech);
        const translation = new TranslationService(appConfig.translation);
        const ocr = new OCRService(appConfig.ocr);

        const orchestrator = new AgentOrchestrator({
          repository,
          ai,
          speech,
          translation,
          ocr
        });

        return createApplication({
          config: appConfig,
          repository,
          ai,
          speech,
          translation,
          ocr,
          orchestrator
        });
      } catch (error) {
        await repository?.close();
        throw error;
      }
    })().catch(error => {
      applicationPromise = null;
      throw error;
    });
  }

  return applicationPromise;
}

export default async function handler(req, res) {
  try {
    const server = await getApplication();
    server.emit('request', req, res);
  } catch (error) {
    console.error('Application initialization failed:', error);

    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        error: 'Application initialization failed'
      }));
    }
  }
}
