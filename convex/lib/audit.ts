import type { GenericMutationCtx } from "convex/server";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { RegistrationStatus } from "./validators";

type MutationCtx = GenericMutationCtx<DataModel>;

export async function appendRegistrationEvent(
  ctx: MutationCtx,
  registration: Doc<"registrations">,
  event: {
    type: Doc<"registrationEvents">["type"];
    actorKind: Doc<"registrationEvents">["actorKind"];
    actorId?: Id<"users">;
    fromStatus?: RegistrationStatus;
    toStatus?: RegistrationStatus;
    detail?: string;
  },
) {
  await ctx.db.insert("registrationEvents", {
    registrationId: registration._id,
    formId: registration.formId,
    type: event.type,
    actorKind: event.actorKind,
    actorId: event.actorId,
    fromStatus: event.fromStatus,
    toStatus: event.toStatus,
    detail: event.detail,
    createdAt: Date.now(),
  });
}
