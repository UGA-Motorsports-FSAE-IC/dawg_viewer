/** The message to show for anything thrown or rejected. */
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
