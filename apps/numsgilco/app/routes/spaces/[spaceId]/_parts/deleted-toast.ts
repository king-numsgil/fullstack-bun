import { toast } from "@numsgil/design";
import { messageFor } from "@/app/errors.ts";
import { location, navigate } from "@/app/router.ts";
import { rpc } from "@/app/rpc.ts";

/**
 * After a note went to the trash (from its page or the editor) and the page moved to
 * `landing`: a toast to undo it. Undo restores the note with its children and opens it again,
 * if the page is still `landing`.
 */
export function deletedToast(title: string, noteId: string, landing: string): void {
    toast({
        message: `Deleted “${title}”.`,
        action: { label: "Undo", run: () => void undo(noteId, landing) },
    });
}

async function undo(noteId: string, landing: string) {
    try {
        const back = await rpc.api.trash.restore({ noteId });
        if (location().pathname === landing) {
            navigate(`/spaces/${back.spaceId}/notes/${back.id}`, { replace: true });
        }
    } catch (failure) {
        toast({ message: messageFor(failure), tone: "danger" });
    }
}
