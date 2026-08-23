"use client";

import { useState } from "react";
import {
  Crown,
  MicOff,
  MonitorOff,
  MoreVertical,
  Shield,
  ShieldOff,
  UserMinus,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { CallPeer } from "@/hooks/useVoiceCall";
import { canModerate, outranks } from "@/lib/groups";
import { assetUrl } from "@/lib/api";
import type { GroupMember, GroupRole } from "@/lib/types";

/** Fila de la lista: alguien en la llamada, o un miembro que no ha entrado. */
interface Row {
  userId: number;
  displayName: string;
  initials: string;
  avatarUrl: string | null;
  role: GroupRole;
  inCall: boolean;
  muted: boolean;
  camOn: boolean;
  sharing: boolean;
  speaking: boolean;
}

const ROLE_LABEL: Record<GroupRole, string> = {
  owner: "Propietario",
  admin: "Admin",
  member: "Miembro",
};

/**
 * Lista de participantes de la sala, al estilo de Discord: quién está en la
 * llamada, quién no, y las acciones de moderación para owner/admin. El backend
 * revalida cada acción, así que ocultar los botones es solo comodidad.
 */
export default function RosterPanel({
  peers,
  members,
  self,
  myRole,
  peerVolumes,
  onVolumeChange,
  onForceMute,
  onForceCamOff,
  onForceShareStop,
  onKick,
  onSetRole,
  onRemoveFromGroup,
  onClose,
}: {
  peers: CallPeer[];
  /** miembros del grupo, para listar también a los que no están en la llamada */
  members: GroupMember[];
  /** estado propio, para pintar la primera fila igual que las demás */
  self: Omit<Row, "role" | "inCall">;
  myRole: GroupRole | null;
  peerVolumes: Record<number, number>;
  onVolumeChange: (userId: number, volume: number) => void;
  onForceMute: (userId: number) => void;
  onForceCamOff: (userId: number) => void;
  onForceShareStop: (userId: number) => void;
  onKick: (userId: number) => void;
  onSetRole: (userId: number, role: "admin" | "member") => void;
  onRemoveFromGroup: (userId: number) => void;
  onClose: () => void;
}) {
  const [openMenu, setOpenMenu] = useState<number | null>(null);
  const iMod = canModerate(myRole);

  const byId = new Map(members.map((m) => [m.id, m]));
  const inCall: Row[] = peers.map((p) => ({
    userId: p.userId,
    displayName: p.displayName,
    initials: p.initials,
    avatarUrl: p.avatarUrl,
    role: p.role ?? byId.get(p.userId)?.role ?? "member",
    inCall: true,
    muted: p.muted,
    camOn: p.camOn,
    sharing: p.shareStreamId != null,
    speaking: p.speaking,
  }));
  const callIds = new Set([...inCall.map((r) => r.userId), self.userId]);
  const away: Row[] = members
    .filter((m) => !callIds.has(m.id))
    .map((m) => ({
      userId: m.id,
      displayName: m.display_name,
      initials: m.initials,
      avatarUrl: m.avatar_url,
      role: m.role,
      inCall: false,
      muted: false,
      camOn: false,
      sharing: false,
      speaking: false,
    }));

  return (
    <aside className="fixed inset-0 z-50 flex flex-col border-line bg-panel sm:static sm:z-auto sm:w-64 sm:shrink-0 sm:rounded-xl sm:border">
      <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <span className="text-xs font-bold">Participantes</span>
        <span className="text-[11px] text-fg3">
          {inCall.length + 1} en llamada
        </span>
        <button
          onClick={onClose}
          title="Cerrar"
          className="ml-auto cursor-pointer text-fg3 hover:text-fg"
        >
          <X size={14} strokeWidth={2} />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        <Section title={`En la llamada · ${inCall.length + 1}`} />
        <RowItem
          row={{ ...self, role: myRole ?? "member", inCall: true }}
          isSelf
          canActOnThis={false}
          volume={null}
          menuOpen={false}
          onToggleMenu={() => {}}
          onVolumeChange={() => {}}
          actions={null}
        />
        {inCall.map((row) => (
          <RowItem
            key={row.userId}
            row={row}
            isSelf={false}
            canActOnThis={iMod && outranks(myRole, row.role)}
            volume={peerVolumes[row.userId] ?? 1}
            menuOpen={openMenu === row.userId}
            onToggleMenu={() =>
              setOpenMenu((v) => (v === row.userId ? null : row.userId))
            }
            onVolumeChange={(v) => onVolumeChange(row.userId, v)}
            actions={
              <Menu
                row={row}
                myRole={myRole}
                onForceMute={onForceMute}
                onForceCamOff={onForceCamOff}
                onForceShareStop={onForceShareStop}
                onKick={onKick}
                onSetRole={onSetRole}
                onRemoveFromGroup={onRemoveFromGroup}
                onDone={() => setOpenMenu(null)}
              />
            }
          />
        ))}

        {away.length > 0 && (
          <>
            <Section title={`En la sala · ${away.length}`} />
            {away.map((row) => (
              <RowItem
                key={row.userId}
                row={row}
                isSelf={false}
                canActOnThis={iMod && outranks(myRole, row.role)}
                volume={null}
                menuOpen={openMenu === row.userId}
                onToggleMenu={() =>
                  setOpenMenu((v) => (v === row.userId ? null : row.userId))
                }
                onVolumeChange={() => {}}
                actions={
                  <Menu
                    row={row}
                    myRole={myRole}
                    onForceMute={onForceMute}
                    onForceCamOff={onForceCamOff}
                    onForceShareStop={onForceShareStop}
                    onKick={onKick}
                    onSetRole={onSetRole}
                    onRemoveFromGroup={onRemoveFromGroup}
                    onDone={() => setOpenMenu(null)}
                  />
                }
              />
            ))}
          </>
        )}
      </div>
    </aside>
  );
}

function Section({ title }: { title: string }) {
  return (
    <div className="px-1.5 pt-2 pb-1 text-[10px] font-bold tracking-wide text-fg3 uppercase">
      {title}
    </div>
  );
}

function RowItem({
  row,
  isSelf,
  canActOnThis,
  volume,
  menuOpen,
  onToggleMenu,
  onVolumeChange,
  actions,
}: {
  row: Row;
  isSelf: boolean;
  canActOnThis: boolean;
  volume: number | null;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onVolumeChange: (v: number) => void;
  actions: React.ReactNode;
}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  return (
    <div
      className={`group relative rounded-lg px-1.5 py-1.5 hover:bg-field ${
        row.inCall ? "" : "opacity-55"
      }`}
    >
      <div className="flex items-center gap-2">
        {row.avatarUrl && !avatarFailed ? (
          <img
            src={assetUrl(row.avatarUrl)}
            alt={row.displayName}
            onError={() => setAvatarFailed(true)}
            className={`h-7 w-7 shrink-0 rounded-full object-cover ${
              row.speaking ? "ring-2 ring-cyan" : ""
            }`}
          />
        ) : (
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-line2 text-[10px] font-semibold text-fg2 ${
              row.speaking ? "ring-2 ring-cyan" : ""
            }`}
          >
            {row.initials || "··"}
          </span>
        )}

        <span className="min-w-0 flex-1 truncate text-xs font-medium">
          {row.displayName}
        </span>

        {row.role === "owner" && (
          <Crown
            size={12}
            strokeWidth={2}
            className="shrink-0 text-(--color-amber)"
            aria-label={ROLE_LABEL.owner}
          />
        )}
        {row.role === "admin" && (
          <Shield
            size={12}
            strokeWidth={2}
            className="shrink-0 text-cyan"
            aria-label={ROLE_LABEL.admin}
          />
        )}
        {row.inCall && row.muted && (
          <MicOff size={12} strokeWidth={2} className="shrink-0 text-red-hi" />
        )}
        {row.inCall && row.sharing && (
          <MonitorOff
            size={12}
            strokeWidth={2}
            className="shrink-0 text-cyan"
            aria-label="Compartiendo pantalla"
          />
        )}

        {canActOnThis && !isSelf && (
          <button
            onClick={onToggleMenu}
            title="Acciones de moderación"
            className="shrink-0 cursor-pointer text-fg3 opacity-0 group-hover:opacity-100 hover:text-fg aria-expanded:opacity-100"
            aria-expanded={menuOpen}
          >
            <MoreVertical size={13} strokeWidth={2} />
          </button>
        )}
      </div>

      {volume != null && (
        <div className="mt-1 flex items-center gap-1.5 pl-9">
          <button
            onClick={() => onVolumeChange(volume === 0 ? 1 : 0)}
            title={
              volume === 0
                ? "Quitar silencio (solo para ti)"
                : "Silenciar (solo para ti)"
            }
            className={`cursor-pointer ${
              volume === 0 ? "text-red-hi" : "text-fg3 hover:text-fg"
            }`}
          >
            {volume === 0 ? (
              <VolumeX size={11} strokeWidth={2} />
            ) : (
              <Volume2 size={11} strokeWidth={2} />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(volume * 100)}
            onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
            title="Volumen de esta persona (solo para ti)"
            className="h-1 w-full cursor-pointer accent-cyan"
          />
        </div>
      )}

      {menuOpen && actions}
    </div>
  );
}

function Menu({
  row,
  myRole,
  onForceMute,
  onForceCamOff,
  onForceShareStop,
  onKick,
  onSetRole,
  onRemoveFromGroup,
  onDone,
}: {
  row: Row;
  myRole: GroupRole | null;
  onForceMute: (id: number) => void;
  onForceCamOff: (id: number) => void;
  onForceShareStop: (id: number) => void;
  onKick: (id: number) => void;
  onSetRole: (id: number, role: "admin" | "member") => void;
  onRemoveFromGroup: (id: number) => void;
  onDone: () => void;
}) {
  const act = (fn: () => void) => () => {
    fn();
    onDone();
  };
  return (
    <div className="mt-1.5 flex flex-col rounded-lg border border-line2 bg-panel2 py-1 text-[11px] shadow-(--shadow-pop)">
      {row.inCall && (
        <>
          <MenuItem
            icon={<MicOff size={11} strokeWidth={2} />}
            label="Silenciar para todos"
            disabled={row.muted}
            onClick={act(() => onForceMute(row.userId))}
          />
          <MenuItem
            icon={<VideoOff size={11} strokeWidth={2} />}
            label="Apagar su cámara"
            disabled={!row.camOn}
            onClick={act(() => onForceCamOff(row.userId))}
          />
          <MenuItem
            icon={<MonitorOff size={11} strokeWidth={2} />}
            label="Detener su pantalla"
            disabled={!row.sharing}
            onClick={act(() => onForceShareStop(row.userId))}
          />
          <MenuItem
            icon={<UserMinus size={11} strokeWidth={2} />}
            label="Sacar de la llamada"
            danger
            onClick={act(() => onKick(row.userId))}
          />
          <hr className="my-1 border-line" />
        </>
      )}
      {/* nombrar admins es potestad exclusiva del owner */}
      {myRole === "owner" &&
        (row.role === "admin" ? (
          <MenuItem
            icon={<ShieldOff size={11} strokeWidth={2} />}
            label="Quitar admin"
            onClick={act(() => onSetRole(row.userId, "member"))}
          />
        ) : (
          <MenuItem
            icon={<Shield size={11} strokeWidth={2} />}
            label="Hacer admin"
            onClick={act(() => onSetRole(row.userId, "admin"))}
          />
        ))}
      <MenuItem
        icon={<UserMinus size={11} strokeWidth={2} />}
        label="Expulsar de la sala"
        danger
        onClick={act(() => onRemoveFromGroup(row.userId))}
      />
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger = false,
  disabled = false,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-left hover:bg-field disabled:cursor-not-allowed disabled:opacity-40 ${
        danger ? "text-red-hi" : "text-fg2"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
