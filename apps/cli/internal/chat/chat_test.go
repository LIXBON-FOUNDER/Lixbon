package chat

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"lixbon.com/cli/internal/agent"
	"lixbon.com/cli/internal/api"
	"lixbon.com/cli/internal/config"
	"lixbon.com/cli/internal/history"
	"lixbon.com/cli/internal/sse"
)

type gateway struct {
	mu        sync.Mutex
	bodies    []map[string]any
	chat      func(n int, w http.ResponseWriter)
	title     string
	models    string
	roleModel string
	titleHits int
}

func (g *gateway) bodyAt(i int) map[string]any {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.bodies[i]
}

func newGateway(t *testing.T) (*gateway, *api.Client) {
	t.Helper()
	g := &gateway{models: `{"data":[{"id":"qwen","name":"Qwen"},{"id":"llama"}]}`}
	mux := http.NewServeMux()
	mux.HandleFunc("/v1/models", func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, g.models) })
	mux.HandleFunc("/api/model-roles", func(w http.ResponseWriter, r *http.Request) {
		if g.roleModel == "" {
			http.NotFound(w, r)
			return
		}
		io.WriteString(w, `{"roles":{"chat":{"model":"`+g.roleModel+`"}}}`)
	})
	mux.HandleFunc("/api/key/info", func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, `{"plan":{"name":"Pro"}}`) })
	mux.HandleFunc("/api/conversations/", func(w http.ResponseWriter, r *http.Request) {
		g.mu.Lock()
		g.titleHits++
		g.mu.Unlock()
		io.WriteString(w, `{"title":"`+g.title+`"}`)
	})
	mux.HandleFunc("/v1/chat/completions", func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		json.NewDecoder(r.Body).Decode(&body)
		g.mu.Lock()
		n := len(g.bodies)
		g.bodies = append(g.bodies, body)
		g.mu.Unlock()
		if g.chat != nil {
			g.chat(n, w)
			return
		}
		reply("respuesta " + string(rune('A'+n)))(w)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return g, api.New(srv.URL+"/v1", "k")
}

func reply(text string) func(http.ResponseWriter) {
	return func(w http.ResponseWriter) {
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{"content": text}}}})
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, "data: "+string(chunk)+"\n\ndata: [DONE]\n\n")
	}
}

func newChat(t *testing.T, client *api.Client, mutate func(*config.Config), opts Options) *Chat {
	t.Helper()
	cfg := config.Default()
	cfg.APIKey, cfg.Model, cfg.Mode = "k", "qwen", ModeAsk
	cfg.Workspace = t.TempDir()
	// Sin el navegador del equipo: las pruebas no dependen de lo instalado.
	cfg.SetExtraString("browser", "off")
	if mutate != nil {
		mutate(&cfg)
	}
	opts.ConfigPath = filepath.Join(t.TempDir(), "config.json")
	opts.Workspace = t.TempDir()
	c, err := New(cfg, client, opts)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(c.Toolbox.Close)
	return c
}

type recorder struct {
	mu     sync.Mutex
	deltas []string
	usage  []string
	notes  []string
	titles []string
	events []agent.Event
}

func (r *recorder) Delta(kind sse.Kind, text string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	switch kind {
	case sse.Content:
		r.deltas = append(r.deltas, text)
	case sse.Usage:
		r.usage = append(r.usage, text)
	}
}
func (r *recorder) Event(e agent.Event) { r.mu.Lock(); r.events = append(r.events, e); r.mu.Unlock() }
func (r *recorder) Note(t string)       { r.mu.Lock(); r.notes = append(r.notes, t); r.mu.Unlock() }
func (r *recorder) Title(t string)      { r.mu.Lock(); r.titles = append(r.titles, t); r.mu.Unlock() }

func TestAskKeepsAndTrimsHistory(t *testing.T) {
	g, client := newGateway(t)
	c := newChat(t, client, func(cfg *config.Config) { cfg.MaxContextMessages = 3 }, Options{})
	for _, q := range []string{"uno", "dos", "tres"} {
		if _, err := c.Send(context.Background(), q, nil); err != nil {
			t.Fatal(err)
		}
	}
	if len(c.History) != 6 {
		t.Fatalf("historial: %d mensajes", len(c.History))
	}
	third := g.bodyAt(2)["messages"].([]any)[1:]
	if len(third) != 3 {
		t.Fatalf("la ventana debe ser de 3 mensajes más el de estilo, fueron %d", len(third))
	}
	if first := third[0].(map[string]any); first["content"] != "dos" {
		t.Fatalf("la ventana debe conservar los más recientes: %v", third)
	}
	if last := third[2].(map[string]any); last["content"] != "tres" {
		t.Fatalf("último mensaje: %v", last)
	}
}

func TestSendStreamsDeltasToTheSink(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(_ int, w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		for _, part := range []string{"ho", "la", " mundo"} {
			chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{"content": part}}}})
			io.WriteString(w, "data: "+string(chunk)+"\n\n")
		}
		io.WriteString(w, "data: [DONE]\n\n")
	}
	c := newChat(t, client, nil, Options{})
	rec := &recorder{}
	answer, err := c.Send(context.Background(), "x", rec)
	if err != nil || answer != "hola mundo" || strings.Join(rec.deltas, "|") != "ho|la| mundo" {
		t.Fatalf("answer=%q deltas=%v err=%v", answer, rec.deltas, err)
	}
}

func TestFailedSendLeavesHistoryUntouched(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(_ int, w http.ResponseWriter) {
		if len(g.bodies) == 2 {
			w.WriteHeader(500)
			io.WriteString(w, `{"detail":"boom"}`)
			return
		}
		reply("ok")(w)
	}
	c := newChat(t, client, nil, Options{})
	c.Send(context.Background(), "uno", nil)
	if _, err := c.Send(context.Background(), "dos", nil); err == nil {
		t.Fatal("esperaba error")
	}
	if len(c.History) != 2 || c.History[1].Content != "ok" {
		t.Fatalf("historial tras el fallo: %+v", c.History)
	}
	if list := c.Store.List(10); len(list) != 1 || list[0].Messages != 2 {
		t.Fatalf("sesión guardada: %+v", list)
	}
}

func TestAutotitleRunsInTheBackgroundAndPersists(t *testing.T) {
	g, client := newGateway(t)
	g.title = "Título del servidor"
	c := newChat(t, client, nil, Options{Autotitle: true})
	rec := &recorder{}
	if _, err := c.Send(context.Background(), "hola", rec); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		rec.mu.Lock()
		got := len(rec.titles)
		rec.mu.Unlock()
		if got > 0 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if c.Title() != "Título del servidor" {
		t.Fatalf("título: %q", c.Title())
	}
	if list := c.Store.List(10); len(list) != 1 || list[0].Title != "Título del servidor" {
		t.Fatalf("el título no se persistió: %+v", list)
	}
	c.Send(context.Background(), "otra", rec)
	time.Sleep(100 * time.Millisecond)
	if g.titleHits != 1 {
		t.Fatalf("el título solo se pide una vez, hubo %d peticiones", g.titleHits)
	}
}

func TestFixedTitleIsNeverRequested(t *testing.T) {
	g, client := newGateway(t)
	c := newChat(t, client, nil, Options{Autotitle: true, Title: "Fijo"})
	c.Send(context.Background(), "hola", nil)
	time.Sleep(100 * time.Millisecond)
	if g.titleHits != 0 || c.Title() != "Fijo" {
		t.Fatalf("hits=%d título=%q", g.titleHits, c.Title())
	}
}

func TestNewConversationAndOpen(t *testing.T) {
	_, client := newGateway(t)
	c := newChat(t, client, nil, Options{})
	c.Send(context.Background(), "primera conversación", nil)
	first := c.ConversationID
	c.SessionTokens = 99
	c.NewConversation()
	if len(c.History) != 0 || c.ConversationID == first || c.SessionTokens != 0 || c.Title() != "" {
		t.Fatalf("estado tras /new: %+v", c)
	}
	c.Send(context.Background(), "segunda", nil)
	if list := c.Store.List(10); len(list) != 2 {
		t.Fatalf("sesiones: %d", len(list))
	}
	if !c.Open(first) {
		t.Fatal("no se pudo reabrir la primera")
	}
	if c.ConversationID != first || len(c.History) != 2 || c.History[0].Content != "primera conversación" || c.SessionTokens != 99 {
		t.Fatalf("estado tras reabrir: id=%s hist=%d tokens=%d", c.ConversationID, len(c.History), c.SessionTokens)
	}
	if c.Open("no-existe") {
		t.Fatal("abrir una sesión inexistente debe fallar")
	}
}

func TestAskCompactsWhenTheWindowFills(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(n int, w http.ResponseWriter) {
		if n == 0 {
			io.WriteString(w, `{"choices":[{"message":{"content":"resumen de lo anterior"}}]}`)
			return
		}
		reply("ok")(w)
	}
	c := newChat(t, client, func(cfg *config.Config) { cfg.ContextWindow = 1000 }, Options{})
	for i := 0; i < 8; i++ {
		c.History = append(c.History, history.User("pregunta "+strings.Repeat("larga ", 60)), history.Assistant("respuesta "+strings.Repeat("larga ", 60)))
	}
	rec := &recorder{}
	if _, err := c.Send(context.Background(), "y ahora?", rec); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(strings.Join(rec.notes, "|"), "compactando") {
		t.Fatalf("notas: %v", rec.notes)
	}
	if !strings.Contains(c.History[0].Content, "resumen de lo anterior") {
		t.Fatalf("primer mensaje: %q", c.History[0].Content)
	}
}

func TestInterruptedStreamKeepsThePartialAnswer(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(_ int, w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{"content": "a medias"}}}})
		io.WriteString(w, "data: "+string(chunk)+"\n\n")
		w.(http.Flusher).Flush()
		time.Sleep(3 * time.Second)
	}
	c := newChat(t, client, nil, Options{})
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(300*time.Millisecond, cancel)
	answer, err := c.Send(ctx, "hola", nil)
	if err != nil || !strings.HasPrefix(answer, "a medias") || !strings.Contains(answer, "interrumpida por el usuario") {
		t.Fatalf("answer=%q err=%v", answer, err)
	}
	if last := c.History[len(c.History)-1]; last.Role != "assistant" || !strings.Contains(last.Content, "interrumpida") {
		t.Fatalf("historial: %+v", c.History)
	}
}

func TestContextUsageCountsOnlyTheConversation(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(n int, w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{"content": "ok"}}}})
		// Un conteo proporcional a lo enviado, como el de un servidor real.
		prompt := len([]rune(mustJSON(g.bodyAt(n)["messages"]))) / 4
		usage, _ := json.Marshal(map[string]any{"usage": map[string]any{"prompt_tokens": prompt, "completion_tokens": 20, "total_tokens": prompt + 20}})
		io.WriteString(w, "data: "+string(chunk)+"\n\ndata: "+string(usage)+"\n\ndata: [DONE]\n\n")
	}
	c := newChat(t, client, func(cfg *config.Config) { cfg.ContextWindow = 1000 }, Options{})
	c.ProjectContext = strings.Repeat("contexto ", 500)
	before, _ := c.ContextUsage()
	if before != 0 {
		t.Fatalf("sin mensajes el contexto debe estar vacío: %d", before)
	}
	c.Mode = ModeAgent
	if empty, _ := c.ContextUsage(); empty != 0 {
		t.Fatalf("el prompt de sistema y las herramientas no cuentan: %d", empty)
	}
	c.Mode, c.ProjectContext = ModeAsk, ""
	// Sin fetch_url: el esquema de la herramienta contaría como sistema.
	c.Session.NativeTools = false
	c.Send(context.Background(), strings.Repeat("palabra ", 100), nil)
	tokens, pct := c.ContextUsage()
	if c.SessionTokens == 0 || c.SessionTokens != c.TurnTokens {
		t.Fatalf("tokens de sesión: %d/%d", c.SessionTokens, c.TurnTokens)
	}
	// El prompt del modo ask y el de estilo van en el conteo pero no cuentan:
	// queda la conversación, ~800 caracteres.
	if tokens < 150 || tokens >= 400 || pct < 15 || before >= tokens {
		t.Fatalf("uso de contexto: %d tokens (%.0f%%), antes %d", tokens, pct, before)
	}
	c.History = append(c.History, history.User(strings.Repeat("x", 20000)))
	if _, pct := c.ContextUsage(); pct != 100 {
		t.Fatalf("el porcentaje se limita al 100%%: %.0f", pct)
	}
}

func TestProbeAndResolveModel(t *testing.T) {
	g, client := newGateway(t)
	c := newChat(t, client, func(cfg *config.Config) { cfg.Model = "" }, Options{})
	acc := c.Probe(context.Background())
	if acc.State != AccountOK || len(acc.Models) != 2 {
		t.Fatalf("cuenta: %+v", acc)
	}
	if c.Cfg.ExtraString("plan_name") != "Pro" {
		t.Fatal("el plan debe quedar cacheado en la configuración")
	}
	needsPick, err := c.ResolveModel(acc)
	if err != nil || !needsPick {
		t.Fatalf("sin rol del servidor hay que elegir: %v %v", needsPick, err)
	}
	g.roleModel = "llama"
	acc = c.Probe(context.Background())
	if needsPick, err = c.ResolveModel(acc); err != nil || needsPick || c.Model != "llama" || c.Cfg.Model != "llama" {
		t.Fatalf("modelo del rol: %v %v %q", needsPick, err, c.Model)
	}
	if _, err := (&Chat{}).ResolveModel(Account{}); err == nil {
		t.Fatal("sin modelos debe fallar")
	}
}

func TestModelPrecedence(t *testing.T) {
	_, client := newGateway(t)
	c := newChat(t, client, func(cfg *config.Config) { cfg.Model, cfg.KeyModel = "cfg", "" }, Options{Model: "flag"})
	if c.Model != "flag" {
		t.Fatalf("--model gana a la config: %q", c.Model)
	}
	c = newChat(t, client, func(cfg *config.Config) { cfg.Model, cfg.KeyModel = "cfg", "fija" }, Options{Model: "flag"})
	if c.Model != "fija" {
		t.Fatalf("key_model gana a todo: %q", c.Model)
	}
}

func TestSwitchingFromAgentToAskDropsToolRoundTrips(t *testing.T) {
	g, client := newGateway(t)
	c := newChat(t, client, nil, Options{})
	calls := []json.RawMessage{json.RawMessage(`{"id":"c1","function":{"name":"mkdir","arguments":{"path":"d"}}}`)}
	c.History = []history.Message{history.User("crea d"), {Role: "assistant", ToolCalls: calls},
		{Role: "tool", Content: "ok", ToolCallID: "c1", Name: "mkdir"}, history.Assistant("hecho")}
	c.Send(context.Background(), "gracias", nil)
	for _, m := range g.bodyAt(0)["messages"].([]any) {
		msg := m.(map[string]any)
		if msg["role"] == "tool" || msg["tool_calls"] != nil {
			t.Fatalf("el round-trip de herramientas no debe viajar en modo ask: %v", msg)
		}
	}
}

func TestEphemeralChatNeverWritesConfigOrConversations(t *testing.T) {
	_, client := newGateway(t)
	touch := func(c *Chat) {
		c.SetModel("otro")
		c.Session.OnAllowedCommands([]string{"npm test"})
		if _, err := c.Send(context.Background(), "hola", nil); err != nil {
			t.Fatal(err)
		}
		c.Persist()
	}

	normal := newChat(t, client, nil, Options{})
	touch(normal)
	if entries, _ := os.ReadDir(filepath.Dir(normal.ConfigPath)); len(entries) == 0 {
		t.Fatal("un chat normal sí escribe config.json y sus conversaciones: la comprobación no mide nada")
	}

	ephemeral := newChat(t, client, nil, Options{Ephemeral: true})
	touch(ephemeral)
	if entries, _ := os.ReadDir(filepath.Dir(ephemeral.ConfigPath)); len(entries) != 0 {
		t.Fatalf("un chat efímero no debe escribir nada: %v", entries)
	}
	if ephemeral.Model != "otro" {
		t.Fatal("el cambio de modelo sí vale para la sesión en curso")
	}
}

func TestEmptyAnswerLeavesNoTraceInAskMode(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(_ int, w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, "data: [DONE]\n\n")
	}
	c := newChat(t, client, nil, Options{})
	if _, err := c.Send(context.Background(), "hola", nil); err != nil {
		t.Fatal(err)
	}
	if tokens, _ := c.ContextUsage(); len(c.History) != 0 || tokens != 0 {
		t.Fatalf("historial %+v, %d tokens", c.History, tokens)
	}
}

// El gateway pone su propio prompt de sistema, que el CLI no ve: el contexto
// tiene que mostrar solo la conversación, medida con los tokens reales.
func TestContextUsageSubtractsTheHiddenSystemPrompt(t *testing.T) {
	const hidden = 1000
	g, client := newGateway(t)
	g.chat = func(n int, w http.ResponseWriter) {
		g.mu.Lock()
		conv := 0
		for _, m := range g.bodies[n]["messages"].([]any) {
			conv += len([]rune(m.(map[string]any)["content"].(string)))
		}
		g.mu.Unlock()
		w.Header().Set("Content-Type", "text/event-stream")
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{"content": "ok"}}}})
		usage, _ := json.Marshal(map[string]any{"usage": map[string]any{"prompt_tokens": hidden + conv/4, "completion_tokens": 7, "total_tokens": hidden + conv/4 + 7}})
		io.WriteString(w, "data: "+string(chunk)+"\n\ndata: "+string(usage)+"\n\ndata: [DONE]\n\n")
	}
	c := newChat(t, client, func(cfg *config.Config) { cfg.ContextWindow = 100000 }, Options{})
	rec := &recorder{}
	c.Send(context.Background(), "hola", rec)
	long := strings.Repeat("palabra ", 400)
	c.Send(context.Background(), long, rec)
	tokens, _ := c.ContextUsage()
	want := (4 + 2 + len(long) + 2) / 4
	if tokens < want*8/10 || tokens > want*12/10 {
		t.Fatalf("contexto %d tokens, la conversación real son ~%d", tokens, want)
	}
	if len(rec.usage) != 2 || rec.usage[0] != "7" {
		t.Fatalf("tokens reales de la respuesta: %v", rec.usage)
	}
}

// Ollama no cuenta el prefijo que reutiliza de su caché: un prompt_tokens
// muy por debajo de lo enviado no se toma como conteo.
func TestContextUsageIgnoresCachedPromptCounts(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(_ int, w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		usage, _ := json.Marshal(map[string]any{"usage": map[string]any{"prompt_tokens": 60, "completion_tokens": 2, "total_tokens": 62}})
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": map[string]any{"content": "ok"}}}})
		io.WriteString(w, "data: "+string(chunk)+"\n\ndata: "+string(usage)+"\n\ndata: [DONE]\n\n")
	}
	c := newChat(t, client, func(cfg *config.Config) { cfg.ContextWindow = 100000 }, Options{})
	c.Send(context.Background(), strings.Repeat("palabra ", 400), nil)
	if tokens, _ := c.ContextUsage(); tokens < 500 {
		t.Fatalf("un prompt cacheado no puede bajar el contexto a %d tokens", tokens)
	}
}

func TestAskModeCanFetchAPageAndKeepsItInTheHistory(t *testing.T) {
	page := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		io.WriteString(w, "Lixbon es una plataforma de IA")
	}))
	defer page.Close()
	g, client := newGateway(t)
	g.chat = func(n int, w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		delta := map[string]any{"content": "Es una plataforma de IA."}
		if n == 0 {
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": "f1",
				"function": map[string]any{"name": "fetch_url", "arguments": `{"url":"` + page.URL + `"}`}}}}
		}
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": delta}}})
		io.WriteString(w, "data: "+string(chunk)+"\n\ndata: [DONE]\n\n")
	}
	c := newChat(t, client, nil, Options{})
	answer, err := c.Send(context.Background(), "busca "+page.URL, nil)
	if err != nil || answer != "Es una plataforma de IA." {
		t.Fatalf("answer=%q err=%v", answer, err)
	}
	var names []string
	for _, tool := range g.bodyAt(0)["tools"].([]any) {
		names = append(names, tool.(map[string]any)["function"].(map[string]any)["name"].(string))
	}
	readOnly := slices.DeleteFunc(slices.Clone(agent.AskTools), func(n string) bool {
		// show_preview solo existe en una sesión de Coding, con panel donde abrirla.
		return strings.HasPrefix(n, "browser_") || n == "show_preview"
	})
	if !slices.Equal(names, readOnly) {
		t.Fatalf("en ask van solo las herramientas de lectura: %v", names)
	}
	if !strings.Contains(mustJSON(g.bodyAt(1)["messages"]), "plataforma de IA") {
		t.Fatalf("el modelo no recibió la página: %v", g.bodyAt(1)["messages"])
	}
	if !strings.Contains(mustJSON(c.History), "TOOL_RESULT fetch_url") {
		t.Fatalf("la página debe quedar en el historial: %+v", c.History)
	}
}

func TestAskModeReadsTheProjectButNeverChangesIt(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(n int, w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		delta := map[string]any{"content": "El README dice hola."}
		switch n {
		case 0:
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": "r1",
				"function": map[string]any{"name": "read_file", "arguments": `{"path":"README.md"}`}}}}
		case 1:
			delta = map[string]any{"tool_calls": []any{map[string]any{"index": 0, "id": "d1",
				"function": map[string]any{"name": "delete_file", "arguments": `{"path":"README.md"}`}}}}
		}
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": delta}}})
		io.WriteString(w, "data: "+string(chunk)+"\n\ndata: [DONE]\n\n")
	}
	c := newChat(t, client, nil, Options{})
	readme := filepath.Join(c.Workspace, "README.md")
	if err := os.WriteFile(readme, []byte("hola desde el proyecto"), 0o644); err != nil {
		t.Fatal(err)
	}
	answer, err := c.Send(context.Background(), "¿qué dice el README?", nil)
	if err != nil || answer != "El README dice hola." {
		t.Fatalf("answer=%q err=%v", answer, err)
	}
	if !strings.Contains(mustJSON(g.bodyAt(1)["messages"]), "hola desde el proyecto") {
		t.Fatalf("el modelo no recibió el archivo: %v", g.bodyAt(1)["messages"])
	}
	if !strings.Contains(mustJSON(g.bodyAt(2)["messages"]), "[modo ask]") {
		t.Fatalf("borrar en ask debe rechazarse: %v", g.bodyAt(2)["messages"])
	}
	if _, err := os.Stat(readme); err != nil {
		t.Fatalf("el modo ask borró un archivo: %v", err)
	}
}

func TestAskModeRetriesWithoutThinkingWhenTheAnswerStaysInTheReasoning(t *testing.T) {
	g, client := newGateway(t)
	g.chat = func(n int, w http.ResponseWriter) {
		w.Header().Set("Content-Type", "text/event-stream")
		delta := map[string]any{"content": "Hay un README."}
		if n == 0 {
			delta = map[string]any{"reasoning_content": "Hay un README, se lo digo."}
		}
		chunk, _ := json.Marshal(map[string]any{"choices": []any{map[string]any{"delta": delta}}})
		io.WriteString(w, "data: "+string(chunk)+"\n\ndata: [DONE]\n\n")
	}
	c := newChat(t, client, nil, Options{})
	answer, err := c.Send(context.Background(), "¿qué hay?", nil)
	if err != nil || answer != "Hay un README." {
		t.Fatalf("answer=%q err=%v", answer, err)
	}
	if think, ok := g.bodyAt(1)["think"]; !ok || think != false {
		t.Fatalf("el reintento va sin razonar: think=%v", think)
	}
}

func mustJSON(v any) string {
	raw, _ := json.Marshal(v)
	return string(raw)
}
