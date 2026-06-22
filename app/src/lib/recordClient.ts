import firestore from "@react-native-firebase/firestore";
import {
  ClientDocSchema,
  type ClientDoc,
  type CreateClientInput,
} from "@laundry/shared";

/**
 * Corporate client directory writer. One doc per client at /clients/{id}.
 * Doc id is auto-generated; we return it for follow-up writes (linking on
 * a quotation, navigating to detail, etc.).
 */

interface CreateClientArgs {
  caller: { uid: string };
  input: CreateClientInput;
}

export async function createClient(args: CreateClientArgs): Promise<string> {
  const ref = firestore().collection("clients").doc();
  const now = Date.now();
  const doc: ClientDoc = ClientDocSchema.parse({
    clientId: ref.id,
    name: args.input.name,
    ...(args.input.companyName ? { companyName: args.input.companyName } : {}),
    ...(args.input.gstin ? { gstin: args.input.gstin } : {}),
    ...(args.input.stateCode ? { stateCode: args.input.stateCode } : {}),
    ...(args.input.address ? { address: args.input.address } : {}),
    mobile: args.input.mobile,
    ...(args.input.email ? { email: args.input.email } : {}),
    ...(args.input.notes ? { notes: args.input.notes } : {}),
    isActive: args.input.isActive ?? true,
    createdBy: args.caller.uid,
    createdAt: now,
  });
  await ref.set(doc);
  return ref.id;
}

export async function updateClient(
  clientId: string,
  patch: Partial<CreateClientInput>,
): Promise<void> {
  await firestore()
    .doc(`clients/${clientId}`)
    .update({
      ...patch,
      updatedAt: Date.now(),
    });
}

export async function setClientActive(
  clientId: string,
  isActive: boolean,
): Promise<void> {
  await firestore()
    .doc(`clients/${clientId}`)
    .update({ isActive, updatedAt: Date.now() });
}
