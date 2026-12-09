import { lazy, Suspense } from "react";
import { DashboardSkeleton } from "./ui/Skeleton";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { RealtimeSync } from "@/features/realtime/RealtimeSync";
import {
  OwnerVenuesProvider,
  useOwnerVenues,
} from "@/features/venues/OwnerVenues";
import { Button, Placeholder, Spinner } from "./ui/primitives";
import { AppLayout } from "./AppLayout";
import { NotificationsWatcher } from "./NotificationsWatcher";
import { LoginPage } from "./pages/Login";
import { RegistrazionePage } from "./pages/Registrazione";
import { NotForWaitersPage } from "./pages/NotForWaiters";
import { NuovaPasswordPage } from "./pages/NuovaPassword";
import { InvitoPage } from "./pages/Invito";
import { HomePage } from "./pages/Home";
import { StoricoPage } from "./pages/Storico";
import { NotifichePage } from "./pages/Notifiche";
import { ChatPage } from "./pages/Chat";
import { PlanningPage } from "./pages/Planning";
import { OrePage } from "./pages/Ore";
import { StaffPage } from "./pages/Staff";
import { AssenzePage } from "./pages/Assenze";
import { RuoliPage } from "./pages/Ruoli";
import { SedePage } from "./pages/Sede";
import { SedeNuovaPage } from "./pages/SedeNuova";
import { SedeDettaglioPage } from "./pages/SedeDettaglio";
import { TeamPage } from "./pages/Team";
import { ImpostazioniPage } from "./pages/Impostazioni";
import { AiutoPage } from "./pages/Aiuto";
import { PianoPage } from "./pages/Piano";
import { ProvaPage } from "./pages/Prova";
import { CopilotPage } from "./pages/Copilot";
import { CopilotBozzaPage } from "./pages/CopilotBozza";
import { CopilotBozzePage } from "./pages/CopilotBozze";
import { RequirePermission } from "./ui/RequirePermission";
import { AccettaTerminiPage } from "./pages/AccettaTermini";
import { resolveLegalGate } from "@/features/legal/gate";
import { usePendingLegalAcceptances } from "@/features/legal/hooks";
const AdminApp = lazy(() => import("./admin/AdminApp").then((module) => ({ default: module.AdminApp })));

export function App() {
  const { session, profile, loading, error, retryProfile, signOut } = useAuth();
  const { pathname } = useLocation();

  if (loading) return <Spinner label="Verifica sessione…" />;

  if (error) {
    return (
      <main className="mx-auto max-w-xl px-6 py-20">
        <Placeholder
          title="Non siamo riusciti a caricare il profilo"
          detail="Controlla la connessione e riprova. Se il problema continua, puoi uscire e accedere di nuovo."
          action={
            <div className="flex gap-2">
              <Button onClick={() => void retryProfile()}>Riprova</Button>
              <Button onClick={() => void signOut()}>Esci</Button>
            </div>
          }
        />
      </main>
    );
  }

  // Davanti a ogni gate: chi arriva da un link ricevuto per email deve poter
  // fare una cosa sola, e se il link è scaduto la pagina lo spiega da sé. Un
  // redirect qui lo lascerebbe fuori per sempre.
  //
  // Due rotte, due storie diverse: `/nuova-password` ha già una sessione (di
  // recupero) e la password la cambia; `/invito` non ha nemmeno un utente — è la
  // pagina che lo crea, scambiando il token dell'email con un account.
  if (pathname === "/nuova-password") return <NuovaPasswordPage />;
  if (pathname === "/invito") return <InvitoPage />;

  // L'amministratore può non avere aziende cliente. Il suo gate server è
  // distinto da OwnerVenuesProvider e dai permessi del titolare.
  if (pathname === "/amministrazione" || pathname.startsWith("/amministrazione/")) {
    return session ? <Suspense fallback={<Spinner label="Caricamento amministrazione…" />}>
      <AdminApp key={session.user.id} />
    </Suspense> : <LoginPage />;
  }

  // Fuori sessione esistono due sole pagine. Il catch-all riporta al login
  // anche il fragment che Supabase lascia nell'URL dopo la conferma email
  // (il client web ha `detectSessionInUrl: false`: quei token non servono, e
  // senza `replace` resterebbero scritti nella barra degli indirizzi).
  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/registrati" element={<RegistrazionePage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  if (!profile) {
    return (
      <main className="mx-auto max-w-xl px-6 py-20">
        <Placeholder
          title="Profilo non disponibile"
          detail="Riprova il caricamento oppure esci e accedi di nuovo."
          action={
            <div className="flex gap-2">
              <Button onClick={() => void retryProfile()}>Riprova</Button>
              <Button onClick={() => void signOut()}>Esci</Button>
            </div>
          }
        />
      </main>
    );
  }

  return (
    // Sopra tutto il resto: `RealtimeSync` deve sapere quali sedi ascoltare,
    // `AppLayout` quante sono, e il gate qui sotto se questa persona gestisce
    // un'azienda — l'unica cosa che la distingue da un dipendente.
    <OwnerVenuesProvider>
      <Dashboard userId={session.user.id} />
    </OwnerVenuesProvider>
  );
}

/**
 * La dashboard vera, dentro `OwnerVenuesProvider`.
 *
 * Il gate del dipendente sta qui e non in `App` perché la risposta arriva
 * dal provider: chi gestisce non è un ruolo scritto sul profilo, è chi ha
 * un'appartenenza con `authority` in un'azienda (`get_my_context`).
 */
function Dashboard({ userId }: { userId: string }) {
  const { signOut } = useAuth();
  const { canManage, isPending, isError, refetch, workspaceId } = useOwnerVenues();
  const legal = usePendingLegalAcceptances(userId);

  // Prima di sapere se gestisce qualcosa non si può rispondere: mostrargli
  // `NotForWaitersPage` e poi sostituirla con la dashboard sarebbe peggio di
  // un attimo di attesa.
  if (isPending) return <DashboardSkeleton />;

  if (isError) {
    return (
      <main className="mx-auto max-w-xl px-6 py-20">
        <Placeholder
          title="Non siamo riusciti a verificare le tue aziende"
          detail="Controlla la connessione e riprova: i tuoi permessi non sono stati modificati."
          action={
            <div className="flex gap-2">
              <Button onClick={() => void refetch()}>Riprova</Button>
              <Button onClick={() => void signOut()}>Esci</Button>
            </div>
          }
        />
      </main>
    );
  }

  // La dashboard è uno strumento da scrivania per chi gestisce una sede. Il
  // dipendente non ha nulla da farci: schermata esplicita, non un redirect
  // silenzioso che lo lascerebbe a chiedersi cosa è andato storto.
  if (!canManage) return <NotForWaitersPage />;

  // Termini e DPA: finché un titolare non accetta la versione in vigore la
  // gestione resta ferma. Una risposta che manca non sblocca.
  const legalState = resolveLegalGate(legal, workspaceId);
  if (legalState.status === "loading") return <DashboardSkeleton />;
  if (legalState.status === "error") {
    return (
      <main className="mx-auto max-w-xl px-6 py-20">
        <Placeholder
          title="Non siamo riusciti a verificare i termini della tua azienda"
          detail="Controlla la connessione e riprova."
          action={
            <div className="flex gap-2">
              <Button onClick={() => void legal.refetch()}>Riprova</Button>
              <Button onClick={() => void signOut()}>Esci</Button>
            </div>
          }
        />
      </main>
    );
  }
  if (legalState.gate.blocked) return <AccettaTerminiPage gate={legalState.gate} />;

  return (
    <>
      {/* Stesso listener dell'app: la dashboard si aggiorna sola quando il
          gestore tocca qualcosa dal telefono. */}
      <RealtimeSync userId={userId} role="manager" />
      {/* RealtimeSync non copre la tabella `notifications`: ci pensa questo,
          come NotificationsListener sull'app. */}
      <NotificationsWatcher userId={userId} />
      <Routes>
        {/* A tutta pagina come la creazione dell'azienda che la precede. */}
        <Route path="/prova" element={<ProvaPage />} />
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/planning" element={<PlanningPage />} />
          <Route path="/storico" element={<StoricoPage />} />
          <Route path="/ore" element={<RequirePermission title="Ore" perms={["can_view_hours"]}><OrePage /></RequirePermission>} />
          <Route path="/staff" element={<RequirePermission title="Team" perms={["can_manage_staff", "can_manage_documents"]}><StaffPage /></RequirePermission>} />
          <Route path="/assenze" element={<AssenzePage />} />
          <Route path="/ruoli" element={<RuoliPage />} />
          <Route path="/notifiche" element={<NotifichePage />} />
          {/* Stessa pagina con e senza thread aperto: la lista resta a sinistra. */}
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/chat/:id" element={<ChatPage />} />
          {/* Come la chat: con o senza conversazione aperta. */}
          <Route path="/copilot" element={<CopilotPage />} />
          {/* "bozze" è un segmento fisso: vince sempre su :id. */}
          <Route path="/copilot/bozze" element={<CopilotBozzePage />} />
          <Route path="/copilot/bozze/:id" element={<CopilotBozzaPage />} />
          <Route path="/copilot/:id" element={<CopilotPage />} />
          <Route path="/sede" element={<SedePage />} />
          <Route path="/sede/nuovo" element={<SedeNuovaPage />} />
          {/* Dopo "nuovo", o il match lo intercetterebbe come un id. */}
          <Route path="/sede/:id" element={<SedeDettaglioPage />} />
          <Route path="/collaboratori" element={<TeamPage />} />
          <Route path="/impostazioni" element={<ImpostazioniPage />} />
          <Route path="/piano" element={<PianoPage />} />
          <Route path="/aiuto" element={<AiutoPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </>
  );
}
