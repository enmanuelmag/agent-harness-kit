import { z } from 'zod'

export const openCodeV2DiagnosticSchema = z.object({
  configPath: z.string().optional(),
  issues: z.array(z.string()),
  runtimeVersion: z.string().optional(),
  runtimeVerified: z.literal(false),
})
export type OpenCodeV2Diagnostic = z.infer<typeof openCodeV2DiagnosticSchema>
