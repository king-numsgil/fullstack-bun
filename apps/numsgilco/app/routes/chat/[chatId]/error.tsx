import type { ErrorProps } from "@numsgil/framework/router";
import { EntryError } from "../../pathfinder/_parts/entry-error.tsx";

/** A chat that does not exist, was deleted, or is someone else's (NOT_FOUND either way). */
export default function ChatError(props: ErrorProps) {
    return <EntryError id="chat-error-page" noun="chat" listPath="/chat/settings" listName="Chat" {...props} />;
}
