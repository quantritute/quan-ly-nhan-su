import { handleDirectoryApi } from './directory.js';
import { handleFeedApi } from './feed.js';
import { handleMilestonesApi } from './milestones.js';
import { handleSurveyApi } from './survey.js';
import { handleKudosApi } from './kudos.js';
import { handleRewardsApi } from './rewards.js';
import { handleEventsApi } from './events.js';

const handlers = [handleDirectoryApi, handleFeedApi, handleMilestonesApi, handleSurveyApi, handleKudosApi, handleRewardsApi, handleEventsApi];

export async function handleHubApi(ctx) {
  if (!ctx.p.startsWith('/api/hub/') && !ctx.p.startsWith('/api/qt/hub/')) return null;
  for (const handle of handlers) {
    const response = await handle(ctx);
    if (response !== null) return response;
  }
  return null;
}
