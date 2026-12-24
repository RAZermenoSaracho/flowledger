import { Link, useLocation, useNavigate } from "react-router-dom";
import { AddRecordButton } from "../../../components/AddRecordButton";
import { ListView } from "../../../components/ListView";
import { routes } from "../../../constants/routes";
import { useListView, useRememberListView } from "../../../hooks/useListView";
import { usePagination } from "../../../hooks/usePagination";
import { recordLinkState } from "../../../utils/recordPager";
import * as notificationModelsClient from "../../../services/notificationModels.client";
import { NotificationModelListItem } from "./NotificationModelListItem";

/** "My Models" tab: a server-paginated `ListView` of the user's models whose rows open the model, with a New button. */
export function MyModelsList() {
  const navigate = useNavigate();
  const location = useLocation();
  const { initialOffset } = useListView("notification-models");
  const list = usePagination({
    queryKey: ["notification-models"],
    resetKey: "notification-models",
    defaultLimit: 20,
    storageKey: "notification-models",
    initialOffset,
    fetchPage: async (pagination) => {
      const { data, meta } = await notificationModelsClient.listNotificationModels(pagination);
      return { items: data, total: meta.total, hasNext: meta.hasNext };
    }
  });

  useRememberListView("notification-models", { offset: list.pager.offset });
  const displayedIds = list.items.map((model) => model.id);

  return (
    <ListView
      title="Notification models"
      subtitle="Scripts that turn bank notification text into transactions."
      actions={
        <AddRecordButton label="model" onClick={() => navigate(routes.newNotificationModel)} />
      }
      items={list.items}
      rowKey={(model) => model.id}
      renderItem={(model) => (
        <NotificationModelListItem
          model={model}
          linkState={recordLinkState(location, displayedIds, model.id, {
            offset: list.pager.offset,
            total: list.pager.total,
            query: { view: "notification-models", limit: list.pager.limit }
          })}
        />
      )}
      isLoading={list.isLoading}
      error={list.error}
      emptyText={
        <>
          No notification models yet. <Link className="text-pine underline" to={routes.newNotificationModel}>Create one</Link>.
        </>
      }
      pager={list.pager}
    />
  );
}
