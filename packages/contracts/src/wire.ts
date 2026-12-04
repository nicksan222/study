import { StandardRPCJsonSerializer, StandardRPCSerializer } from '@orpc/client/standard';

/** The oRPC wire encoding, shared by HTTP and the live socket so bigints and dates survive. */
export const wire = new StandardRPCSerializer(new StandardRPCJsonSerializer());
