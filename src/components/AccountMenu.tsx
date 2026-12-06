import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCOUNT_PASSWORD_EVENT, ACCOUNT_PHOTO_EVENT } from "@/lib/preferences";
import { openWelcomeTutorial } from "@/components/WelcomeTutorial";
import { addMobilePrefix, isMobilePathname, stripMobilePrefix } from "@/lib/mobileMode";
import { Camera, ChevronDown, GraduationCap, KeyRound, Monitor, Settings, Smartphone, Loader2, LockKeyhole, ShieldCheck, Trash2, Upload } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { BrokerAvatar } from "@/components/BrokerAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { authErrorMessage } from "@/lib/authErrors";
import { fileToAvatarDataUrl } from "@/lib/image";
import { cn } from "@/lib/utils";

const db = supabase as any;

export function AccountMenu({
  fullName,
  email,
  brokerId,
  isManager,
  roleLabel,
  mobile = false,
  primary = false,
  compact = false,
}: {
  fullName: string;
  email: string;
  brokerId?: string | null;
  isManager: boolean;
  /** Cargo mostrado na conta (Gestor, Gerente, Secretária, Jurídico ou Corretor). Sem ele: Gestor ou Corretor. */
  roleLabel?: string;
  mobile?: boolean;
  /** A instância principal abre as janelas de foto/senha pedidas pela página de configurações. */
  primary?: boolean;
  /** Só a foto, redonda (barra superior da versão mobile). */
  compact?: boolean;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const accountAvatar = useQuery({
    queryKey: ["account-avatar", brokerId ?? "self"],
    queryFn: async (): Promise<string | null> => {
      const { data: sessionData } = await supabase.auth.getSession();
      const sessionUser = sessionData.session?.user;
      // A foto fica no cadastro do perfil. (Antes ela também ia para os dados de login, o que deixava o
      // token gigante e fazia o servidor recusar chamadas às funções.)
      let metadataAvatar = (sessionUser?.user_metadata?.avatar_url as string | null | undefined) ?? null;
      if (sessionUser) {
        const { data: profile } = await db.from("profiles").select("avatar_url").eq("id", sessionUser.id).maybeSingle();
        if (profile?.avatar_url) metadataAvatar = profile.avatar_url as string;
      }

      if (!brokerId) return metadataAvatar;

      const { data, error } = await db
        .from("brokers")
        .select("photo_url")
        .eq("id", brokerId)
        .maybeSingle();

      if (!error && data) return (data.photo_url as string | null | undefined) ?? null;
      return metadataAvatar;
    },
    staleTime: 60_000,
  });
  const avatarUrl = accountAvatar.data ?? null;

  // Limpeza única: se a foto antiga ainda estiver dentro dos dados de login, tira de lá (ela já está no perfil)
  // e renova o token. Um token com a foto embutida passa de dezenas de KB e o servidor recusa as chamadas.
  const cleanedMetadata = useRef(false);
  useEffect(() => {
    if (cleanedMetadata.current) return;
    cleanedMetadata.current = true;
    void (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const user = data.session?.user;
        const old = user?.user_metadata?.avatar_url as string | undefined;
        if (!user || !old) return;
        // garante que o perfil tem a foto antes de apagá-la dos dados de login (sem sobrescrever uma foto mais nova)
        const { data: profile } = await db.from("profiles").select("avatar_url").eq("id", user.id).maybeSingle();
        if (!profile?.avatar_url) await db.rpc("update_my_account_avatar", { _avatar_url: old });
        await supabase.auth.updateUser({ data: { avatar_url: null } });
        await supabase.auth.refreshSession();
      } catch {
        // sem consequência: tenta de novo no próximo acesso
      }
    })();
  }, []);

  const [photoOpen, setPhotoOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  useEffect(() => {
    if (!primary) return;
    const openPhoto = () => setPhotoOpen(true);
    const openPassword = () => setPasswordOpen(true);
    window.addEventListener(ACCOUNT_PHOTO_EVENT, openPhoto);
    window.addEventListener(ACCOUNT_PASSWORD_EVENT, openPassword);
    return () => {
      window.removeEventListener(ACCOUNT_PHOTO_EVENT, openPhoto);
      window.removeEventListener(ACCOUNT_PASSWORD_EVENT, openPassword);
    };
  }, [primary]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);

  useEffect(() => {
    if (!photoOpen) setPhoto(avatarUrl);
  }, [avatarUrl, photoOpen]);

  async function pickPhoto(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecione um arquivo de imagem válido.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast.error("A imagem deve ter no máximo 8 MB.");
      return;
    }

    try {
      setPhoto(await fileToAvatarDataUrl(file, 320));
    } catch {
      toast.error("Não foi possível processar esta imagem.");
    }
  }

  async function savePhoto() {
    setPhotoSaving(true);
    try {
      const { error: profileError } = await db.rpc("update_my_account_avatar", {
        _avatar_url: photo,
      });
      if (profileError) {
        const message = String(profileError.message ?? "");
        if (message.includes("update_my_account_avatar") || message.includes("schema cache")) {
          throw new Error("A atualização de foto ainda não foi instalada no Lovable Cloud. Execute o SQL desta atualização.");
        }
        throw profileError;
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["account-avatar"] }),
        queryClient.invalidateQueries({ queryKey: ["current-access"] }),
        queryClient.invalidateQueries({ queryKey: ["brokers"] }),
        queryClient.invalidateQueries({ queryKey: ["ranking-summary"] }),
      ]);

      toast.success(photo ? "Foto de perfil atualizada." : "Foto de perfil removida.");
      setPhotoOpen(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível atualizar a foto de perfil.");
    } finally {
      setPhotoSaving(false);
    }
  }

  function closePasswordDialog(next: boolean) {
    if (passwordSaving) return;
    setPasswordOpen(next);
    if (!next) {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();

    if (!email.trim()) {
      toast.error("Não foi possível identificar o e-mail desta conta.");
      return;
    }
    if (currentPassword.length < 6) {
      toast.error("Informe sua senha atual.");
      return;
    }
    if (newPassword.length < 8) {
      toast.error("A nova senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("A confirmação da nova senha não confere.");
      return;
    }
    if (newPassword === currentPassword) {
      toast.error("A nova senha deve ser diferente da senha atual.");
      return;
    }

    setPasswordSaving(true);
    try {
      const { error: verificationError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: currentPassword,
      });
      if (verificationError) throw new Error("A senha atual está incorreta.");

      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) throw updateError;

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordOpen(false);
      toast.success("Senha alterada com sucesso.");
    } catch (error) {
      toast.error(authErrorMessage(error, "Não foi possível alterar a senha."));
    } finally {
      setPasswordSaving(false);
    }
  }

  const inMobileVersion = typeof window !== "undefined" && isMobilePathname(window.location.pathname);
  const trigger = compact ? (
    <button type="button" data-tour="account-menu" aria-label="Minha conta" className="grid size-11 place-items-center rounded-full outline-none ring-2 ring-white/20 transition active:scale-95">
      <BrokerAvatar name={fullName} photoUrl={avatarUrl} className="size-9 ring-0" />
    </button>
  ) : mobile ? (
    <Button type="button" data-tour="account-menu" variant="outline" className="w-full justify-start rounded-xl">
      <BrokerAvatar name={fullName} photoUrl={avatarUrl} className="size-7" />
      <span className="min-w-0 flex-1 truncate text-left">Minha conta</span>
      <ChevronDown className="size-3.5 text-muted-foreground" />
    </Button>
  ) : (
    <button
      type="button"
      className="hidden items-center gap-2.5 rounded-xl border border-black/[0.09] bg-card px-2.5 py-1.5 text-xs shadow-[0_8px_24px_-20px_rgba(0,0,0,.28)] transition-all hover:border-orange-600/25 hover:bg-orange-500/[0.025] hover:shadow-[0_10px_28px_-20px_rgba(0,0,0,.34)] md:flex"
      data-tour="account-menu"
      aria-label="Minha conta e configurações"
    >
      <BrokerAvatar name={fullName} photoUrl={avatarUrl} className="size-8 ring-0" />
      <span className="hidden min-w-0 text-left lg:block">
        <span className="block max-w-36 truncate font-bold text-foreground">{fullName}</span>
        <span className="mt-0.5 flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <ShieldCheck className={cn("size-3", isManager ? "text-orange-500" : "text-muted-foreground")} />
          {roleLabel ?? (isManager ? "Gestor" : "Corretor")}
        </span>
      </span>
      <ChevronDown className="size-3.5 text-muted-foreground" />
    </button>
  );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72 rounded-2xl border-black/10 p-2 shadow-[0_22px_65px_-28px_rgba(0,0,0,.28)]">
          <DropdownMenuLabel className="flex items-center gap-3 rounded-xl bg-[#f7fafc] px-3 py-3 font-normal">
            <BrokerAvatar name={fullName} photoUrl={avatarUrl} className="size-11" />
            <span className="min-w-0">
              <span className="block truncate text-sm font-black text-foreground">{fullName}</span>
              <span className="mt-0.5 block truncate text-[10px] text-muted-foreground">{email}</span>
              <span className="mt-1 block text-[9px] font-black uppercase tracking-[0.13em] text-orange-700 dark:text-orange-500">{roleLabel ?? (isManager ? "Gestor" : "Corretor")}</span>
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator className="my-2 bg-zinc-900/[0.08]" />
          <DropdownMenuItem data-tour="account-settings" className="cursor-pointer rounded-xl px-3 py-2.5 font-semibold text-foreground" onSelect={() => void navigate({ to: (inMobileVersion ? addMobilePrefix("/configuracoes") : "/configuracoes") as never })}>
            <Settings className="size-4 text-orange-500" />
            Configurações
          </DropdownMenuItem>
          <DropdownMenuItem className="cursor-pointer rounded-xl px-3 py-2.5 font-semibold text-foreground" onSelect={() => setPhotoOpen(true)}>
            <Camera className="size-4 text-orange-500" />
            Alterar foto de perfil
          </DropdownMenuItem>
          <DropdownMenuItem className="cursor-pointer rounded-xl px-3 py-2.5 font-semibold text-foreground" onSelect={() => setPasswordOpen(true)}>
            <KeyRound className="size-4 text-orange-500" />
            Trocar senha da conta
          </DropdownMenuItem>
          <DropdownMenuItem className="cursor-pointer rounded-xl px-3 py-2.5 font-semibold text-foreground" onSelect={() => { window.location.assign(inMobileVersion ? `${stripMobilePrefix(window.location.pathname)}${window.location.search}` : addMobilePrefix(window.location.pathname)); }}>
            {inMobileVersion ? <Monitor className="size-4 text-orange-500" /> : <Smartphone className="size-4 text-orange-500" />}
            {inMobileVersion ? "Abrir versão para computador" : "Abrir versão mobile (celular/tablet)"}
          </DropdownMenuItem>
          <DropdownMenuItem className="cursor-pointer rounded-xl px-3 py-2.5 font-semibold text-foreground" onSelect={() => openWelcomeTutorial()}>
            <GraduationCap className="size-4 text-orange-500" />
            Tutorial do sistema
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={photoOpen} onOpenChange={(next) => !photoSaving && setPhotoOpen(next)}>
        <DialogContent className="overflow-hidden rounded-[1.8rem] border-black/10 p-0 sm:max-w-md">
          <div className="bg-[linear-gradient(135deg,#121212_0%,#252525_65%,#492715_135%)] px-6 py-6 text-white">
            <DialogHeader className="text-left">
              <DialogTitle className="text-2xl font-black tracking-[-0.03em] text-white">Foto de perfil</DialogTitle>
              <DialogDescription className="text-white/55">Sua foto será usada no seu perfil e, quando você for corretor, também nas áreas de desempenho.</DialogDescription>
            </DialogHeader>
          </div>

          <div className="px-6 py-7">
            <div className="flex flex-col items-center text-center">
              <BrokerAvatar name={fullName} photoUrl={photo} className="size-28 border-4 border-white shadow-[0_18px_55px_-25px_rgba(0,0,0,.32)] ring-1 ring-black/10" />
              <p className="mt-4 text-sm font-black text-foreground">{fullName}</p>
              <p className="mt-1 text-[10px] text-muted-foreground">JPG, PNG ou WEBP · máximo 8 MB</p>
            </div>

            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <Label htmlFor={`account-photo-${mobile ? "mobile" : "desktop"}`} className="cursor-pointer">
                <span className="flex h-11 items-center justify-center gap-2 rounded-xl bg-black px-4 text-sm font-bold text-white transition-colors hover:bg-zinc-900">
                  <Upload className="size-4" /> {photo ? "Escolher outra" : "Escolher foto"}
                </span>
              </Label>
              <input
                id={`account-photo-${mobile ? "mobile" : "desktop"}`}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => {
                  void pickPhoto(event.target.files?.[0]);
                  event.currentTarget.value = "";
                }}
              />
              <Button type="button" variant="outline" className="h-11 rounded-xl" disabled={!photo || photoSaving} onClick={() => setPhoto(null)}>
                <Trash2 className="size-4" /> Remover foto
              </Button>
            </div>
          </div>

          <DialogFooter className="border-t border-black/[0.07] px-6 py-4">
            <Button type="button" variant="ghost" className="rounded-xl" disabled={photoSaving} onClick={() => setPhotoOpen(false)}>Cancelar</Button>
            <Button type="button" className="rounded-xl bg-black hover:bg-zinc-900" disabled={photoSaving || photo === avatarUrl} onClick={() => void savePhoto()}>
              {photoSaving ? <Loader2 className="size-4 animate-spin" /> : <Camera className="size-4" />}
              Salvar foto
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={passwordOpen} onOpenChange={closePasswordDialog}>
        <DialogContent className="overflow-hidden rounded-[1.8rem] border-black/10 p-0 sm:max-w-md">
          <div className="bg-[linear-gradient(135deg,#121212_0%,#252525_65%,#492715_135%)] px-6 py-6 text-white">
            <DialogHeader className="text-left">
              <div className="mb-2 flex size-10 items-center justify-center rounded-2xl bg-white/[0.08] text-orange-200">
                <LockKeyhole className="size-5" />
              </div>
              <DialogTitle className="text-2xl font-black tracking-[-0.03em] text-white">Trocar senha</DialogTitle>
              <DialogDescription className="text-white/55">Confirme sua senha atual antes de definir uma nova senha para a conta.</DialogDescription>
            </DialogHeader>
          </div>

          <form onSubmit={changePassword}>
            <div className="space-y-4 px-6 py-6">
              <div className="space-y-1.5">
                <Label htmlFor={`current-password-${mobile ? "mobile" : "desktop"}`} className="text-xs font-bold text-foreground">Senha atual</Label>
                <Input
                  id={`current-password-${mobile ? "mobile" : "desktop"}`}
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  className="h-11 rounded-xl"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`new-password-${mobile ? "mobile" : "desktop"}`} className="text-xs font-bold text-foreground">Nova senha</Label>
                <Input
                  id={`new-password-${mobile ? "mobile" : "desktop"}`}
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  className="h-11 rounded-xl"
                  required
                />
                <p className="text-[10px] text-muted-foreground">Use pelo menos 8 caracteres.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`confirm-password-${mobile ? "mobile" : "desktop"}`} className="text-xs font-bold text-foreground">Confirmar nova senha</Label>
                <Input
                  id={`confirm-password-${mobile ? "mobile" : "desktop"}`}
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  className="h-11 rounded-xl"
                  required
                />
              </div>
            </div>

            <DialogFooter className="border-t border-black/[0.07] px-6 py-4">
              <Button type="button" variant="ghost" className="rounded-xl" disabled={passwordSaving} onClick={() => closePasswordDialog(false)}>Cancelar</Button>
              <Button type="submit" className="rounded-xl bg-black hover:bg-zinc-900" disabled={passwordSaving || !currentPassword || newPassword.length < 8 || confirmPassword.length < 8}>
                {passwordSaving ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
                Alterar senha
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
