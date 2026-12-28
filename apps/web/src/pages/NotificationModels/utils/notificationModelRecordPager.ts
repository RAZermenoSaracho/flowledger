import { routes } from "../../../constants/routes";
import { listNotificationModels } from "../../../services/notificationModels.client";
import type { PagerQuery, RecordPagerConfig } from "../../../types/recordPager.types";

/** One window of the "My Models" list. */
async function fetchModelWindow(_query: PagerQuery, offset: number, limit: number) {
  const { data, meta } = await listNotificationModels({ kind: "range", offset, limit });
  return { ids: data.map((model) => model.id), total: meta.total ?? offset + data.length };
}

/** Previous/next config of the notification model view. */
export function notificationModelRecordPager(id: string): RecordPagerConfig {
  return { id, path: (modelId) => routes.notificationModel(modelId), fetchWindow: fetchModelWindow };
}
