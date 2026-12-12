import { useInfiniteQuery } from "@tanstack/react-query"
import { Loader2, MoreHorizontal, Pencil, Search, SquarePen, Trash2 } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { toast } from "sonner"
import { formatRelative } from "@qticaret/admin-ui/lib/format"
import { cn } from "@qticaret/admin-ui/lib/utils"
import { ErrorState, LoadingRows } from "@qticaret/admin-ui/patterns/states"
import { Button } from "@qticaret/admin-ui/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@qticaret/admin-ui/ui/dropdown-menu"
import { Input } from "@qticaret/admin-ui/ui/input"
import { conversationsQuery, loadedConversations, useDeleteConversation } from "../api/queries"
import type { Conversation } from "../api/types"
import { groupConversations } from "../groups"
import { hasPlans } from "../api/planned"
import {
  ConversationHasPlansDialog,
  DeleteConversationDialog,
  RenameConversationDialog,
} from "./conversation-dialogs"

interface ConversationListProps {
  openId: string | null
  onOpen: (id: string) => void
  /** "Yeni sohbet", the column's first row. */
  onNew: () => void
  /**
   * A conversation is about to be deleted: the page leaves it first if it is the open one,
   * so its messages are not asked for again once it is gone.
   */
  onDeleting: (id: string) => void
}

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"

function ConversationRow({
  conversation,
  open,
  onOpen,
  onRename,
  onDelete,
}: {
  conversation: Conversation
  open: boolean
  onOpen: () => void
  onRename: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  return (
    <li
      className={cn(
        "group relative flex items-center rounded-md transition-colors hover:bg-muted",
        open && "bg-muted"
      )}
    >
      <button
        type="button"
        aria-current={open ? "page" : undefined}
        onClick={onOpen}
        title={formatRelative(conversation.updated_at)}
        className={cn("flex min-w-0 flex-1 rounded-md py-1.5 pr-9 pl-2.5 text-left", FOCUS)}
      >
        <span className={cn("truncate text-sm leading-6", open && "font-medium")}>
          {conversation.title}
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t("ai.chat.itemMenu", { title: conversation.title })}
            className={cn(
              "absolute top-1/2 right-1 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground",
              "transition-[opacity,background-color,color] hover:bg-background hover:text-foreground",
              "md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 md:data-[state=open]:opacity-100",
              FOCUS
            )}
          >
            <MoreHorizontal aria-hidden="true" className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onRename}>
            <Pencil aria-hidden="true" />
            {t("ai.chat.rename")}
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={onDelete}>
            <Trash2 aria-hidden="true" />
            {t("ai.chat.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

/**
 * The asker's conversations as a plain list (ChatGPT's and Claude's
 * history): "Yeni sohbet" as its first row (a row like the others, not a
 * button's box), a small search field, then the latest first under
 * "Bugün / Son 7 gün / Daha eski", each with its menu (rename, delete
 * after asking), and "Daha fazla göster" while the server has more.
 */
export function ConversationList({ openId, onOpen, onNew, onDeleting }: ConversationListProps) {
  const { t } = useTranslation()
  const list = useInfiniteQuery(conversationsQuery())
  const remove = useDeleteConversation()
  const [renaming, setRenaming] = useState<Conversation | null>(null)
  const [deleting, setDeleting] = useState<Conversation | null>(null)
  const [held, setHeld] = useState(false)
  const conversations = loadedConversations(list.data)
  // By title, among those loaded: nothing is asked of the server
  const [search, setSearch] = useState("")
  const wanted = search.trim().toLocaleLowerCase("tr-TR")
  const matching =
    wanted === ""
      ? conversations
      : conversations.filter((each) => each.title.toLocaleLowerCase("tr-TR").includes(wanted))
  const groups = groupConversations(matching)

  return (
    <nav aria-label={t("ai.chat.list")} className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-col gap-1 px-2 pt-2 pb-1 md:pt-3">
        <button
          type="button"
          onClick={onNew}
          className={cn(
            "flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors hover:bg-muted",
            FOCUS
          )}
        >
          <SquarePen aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          {t("ai.chat.newChat")}
        </button>
        {conversations.length > 0 ? (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={search}
              aria-label={t("ai.chat.search")}
              placeholder={t("ai.chat.search")}
              className="h-8 border-transparent bg-transparent pl-8 shadow-none hover:bg-muted dark:bg-transparent"
              onChange={(event) => {
                setSearch(event.target.value)
              }}
            />
          </div>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-2 pb-3">
        {list.isPending ? <LoadingRows rows={4} /> : null}
        {list.isError && conversations.length === 0 ? (
          <ErrorState
            text={t("ai.chat.listError")}
            onRetry={() => {
              void list.refetch()
            }}
          />
        ) : null}
        {list.isSuccess && conversations.length === 0 ? (
          <p className="px-2.5 py-2 text-[13px] text-muted-foreground">{t("ai.chat.listEmpty")}</p>
        ) : null}
        {conversations.length > 0 && matching.length === 0 ? (
          <p className="px-2.5 py-2 text-[13px] text-muted-foreground">
            {t("ai.chat.searchEmpty")}
          </p>
        ) : null}
        {groups.map(({ group, items }) => (
          <section key={group} className="flex flex-col gap-0.5">
            <h3 className="px-2.5 py-1 text-xs font-medium text-muted-foreground">
              {t(`ai.chat.groups.${group}`)}
            </h3>
            <ul className="flex flex-col gap-0.5">
              {items.map((conversation) => (
                <ConversationRow
                  key={conversation.id}
                  conversation={conversation}
                  open={conversation.id === openId}
                  onOpen={() => {
                    onOpen(conversation.id)
                  }}
                  onRename={() => {
                    setRenaming(conversation)
                  }}
                  onDelete={() => {
                    setDeleting(conversation)
                  }}
                />
              ))}
            </ul>
          </section>
        ))}
        {list.hasNextPage ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={list.isFetchingNextPage}
            onClick={() => {
              void list.fetchNextPage()
            }}
          >
            {list.isFetchingNextPage ? <Loader2 className="animate-spin" /> : null}
            {t("ai.chat.loadMore")}
          </Button>
        ) : null}
      </div>
      {renaming ? (
        <RenameConversationDialog
          conversation={renaming}
          onClose={() => {
            setRenaming(null)
          }}
        />
      ) : null}
      {deleting ? (
        <DeleteConversationDialog
          conversation={deleting}
          onClose={() => {
            setDeleting(null)
          }}
          onConfirm={() => {
            const id = deleting.id
            onDeleting(id)
            remove.mutate(id, {
              onError: (failure) => {
                // A plan still waits in it (adr/0093 Ek "Planlı eylemler"): kept, and said why
                if (hasPlans(failure)) {
                  setHeld(true)
                  if (id === openId) {
                    onOpen(id)
                  }
                  return
                }
                toast.error(t("ai.chat.deleteError"))
              },
            })
          }}
        />
      ) : null}
      <ConversationHasPlansDialog open={held} onOpenChange={setHeld} />
    </nav>
  )
}
