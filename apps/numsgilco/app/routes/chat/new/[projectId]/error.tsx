import type { ErrorProps } from "@numsgil/framework/router";
import { EntryError } from "../../../pathfinder/_parts/entry-error.tsx";

/** A project that does not exist, was deleted, or is someone else's. */
export default function NewChatError(props: ErrorProps) {
    return <EntryError id="new-chat-error" noun="project" listPath="/chat/settings" listName="Chat" {...props} />;
}
