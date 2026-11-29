-- Elimina `ai_summary`: il contesto per l'IA è `ai_context` (che usa `monthly_summary`, che resta). Nessun codice, test o funzione la usa più.
drop function public.ai_summary(date, date);
