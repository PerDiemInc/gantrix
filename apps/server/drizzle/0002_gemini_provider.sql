ALTER TABLE "connections" DROP CONSTRAINT IF EXISTS "connections_provider_valid";--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_provider_valid" CHECK (provider in ('ollama', 'openai', 'anthropic', 'gemini', 'claude-code', 'codex', 'http', 'github', 'slack'));
