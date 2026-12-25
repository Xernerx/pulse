/** @format */

'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
	ArrowLeft,
	Box,
	Cpu,
	ExternalLink,
	Eye,
	EyeOff,
	FileCode2,
	Folder,
	FolderOpen,
	GitBranch,
	HardDrive,
	KeyRound,
	Play,
	Plus,
	RefreshCw,
	Rocket,
	RotateCw,
	Save,
	Server,
	Square,
	Terminal,
	Trash2,
	Upload,
	X,
} from 'lucide-react';
import { resolvePanelTarget, type NetworkSite, type PanelServer, type PulseClient } from '@xernerx/pulse-shared';
import { Button } from '@xernerx/pulse-ui';

interface RemoteContainer {
	id: string;
	shortId: string;
	name: string;
	image: string;
	state: string;
	status: string;
	ports?: Array<{ privatePort: number; publicPort?: number }>;
}

interface RemoteProject {
	id: string;
	name: string;
	slug: string;
	repoUrl: string;
	branch: string;
	buildMode: string;
	lastDeploymentId?: string;
	lastDeploymentStatus?: string;
	lastCommitSha?: string;
	lastCommitMessage?: string;
	envCount: number;
	envDirtySince?: string | null;
}

interface RemoteEnvVar {
	id: string;
	key: string;
	value: string;
	masked: boolean;
	secret: boolean;
	scope: 'runtime' | 'build' | 'both';
	comment?: string;
}

interface RemoteFileEntry {
	name: string;
	path: string;
	kind: 'file' | 'directory' | 'symlink';
	sizeBytes: number;
}

interface RemoteLogLine {
	stream: 'stdout' | 'stderr' | 'system';
	line: string;
	timestamp: string;
}

function RelayLogStreamPanel({
	serverId,
	channel,
	params,
	relayUrl,
	token,
	title,
	onClose,
}: {
	serverId: string;
	channel: 'container-logs' | 'deploy-logs';
	params: Record<string, unknown>;
	relayUrl: string;
	token: string | null;
	title: string;
	onClose: () => void;
}) {
	const [lines, setLines] = useState<RemoteLogLine[]>([]);
	const [connected, setConnected] = useState(false);
	const boxRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		if (!relayUrl || !token) return;
		const streamId = `st-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
		const wsBase = relayUrl.replace(/\/+$/, '');
		const ws = new WebSocket(`${wsBase}/ws/client?token=${encodeURIComponent(token)}`);

		ws.onopen = () => {
			setConnected(true);
			ws.send(
				JSON.stringify({
					type: 'panel:stream-subscribe',
					streamId,
					targetServerId: serverId,
					channel,
					params,
				})
			);
		};

		ws.onmessage = (ev) => {
			try {
				const msg = JSON.parse(String(ev.data)) as { type?: string; streamId?: string; payload?: RemoteLogLine; error?: string };
				if (msg.streamId !== streamId) return;
				if (msg.type === 'panel:stream-chunk' && msg.payload) {
					setLines((prev) => [...prev.slice(-1000), msg.payload!]);
				} else if (msg.type === 'panel:stream-end' && msg.error) {
					setLines((prev) => [...prev, { stream: 'stderr', line: msg.error!, timestamp: new Date().toISOString() }]);
				}
			} catch {
				// ignore
			}
		};

		ws.onclose = () => setConnected(false);

		return () => {
			try {
				if (ws.readyState === WebSocket.OPEN) {
					ws.send(JSON.stringify({ type: 'panel:stream-unsubscribe', streamId }));
				}
				ws.close();
			} catch {
				// ignore
			}
		};
	}, [serverId, channel, JSON.stringify(params), relayUrl, token]);

	useEffect(() => {
		if (boxRef.current) {
			boxRef.current.scrollTop = boxRef.current.scrollHeight;
		}
	}, [lines]);

	return (
		<div className="rounded-2xl border border-(--border)/20 bg-[#0b0b10] overflow-hidden">
			<div className="flex items-center justify-between px-3 py-2 border-b border-white/10 bg-white/[0.03] text-xs">
				<div className="flex items-center gap-2">
					<span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400 animate-pulse' : 'bg-zinc-500'}`} />
					<span className="font-semibold text-zinc-200">{title}</span>
					<span className="text-[11px] text-zinc-500 font-mono">via Pulse Relay</span>
				</div>
				<button type="button" onClick={onClose} className="text-zinc-400 hover:text-white">
					<X className="h-4 w-4" />
				</button>
			</div>
			<div ref={boxRef} className="h-72 overflow-auto p-3 font-mono text-xs space-y-0.5">
				{lines.length === 0 ? (
					<div className="text-zinc-500">Connecting to live stream over Pulse Relay...</div>
				) : (
					lines.map((l, i) => (
						<div key={`${l.timestamp}-${i}`} className="flex gap-2">
							<span className="text-zinc-600 shrink-0">{l.timestamp.slice(11, 23)}</span>
							<span className={l.stream === 'stderr' ? 'text-rose-400' : l.stream === 'system' ? 'text-[#a78bfa]' : 'text-zinc-200'}>{l.line}</span>
						</div>
					))
				)}
			</div>
		</div>
	);
}

export function ServersTab({
	servers,
	sites,
	client,
	relayUrl,
	onRefresh,
	onDeleteServer,
	showToast,
}: {
	servers: PanelServer[];
	sites: NetworkSite[];
	client: PulseClient;
	relayUrl: string;
	onRefresh: () => void;
	onDeleteServer: (server: PanelServer) => void;
	showToast: (type: 'ok' | 'err' | 'pending', text: string) => void;
}) {
	const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
	const [consoleTab, setConsoleTab] = useState<'containers' | 'projects' | 'env' | 'files'>('containers');

	// Remote state for active server
	const [containers, setContainers] = useState<RemoteContainer[]>([]);
	const [projects, setProjects] = useState<RemoteProject[]>([]);
	const [selectedProjectId, setSelectedProjectId] = useState<string>('');
	const [envVars, setEnvVars] = useState<RemoteEnvVar[]>([]);
	const [revealedEnv, setRevealedEnv] = useState<Record<string, string>>({});
	const [envKey, setEnvKey] = useState('');
	const [envVal, setEnvVal] = useState('');
	const [bulkEnv, setBulkEnv] = useState('');
	const [showBulkEnv, setShowBulkEnv] = useState(false);

	// New Git project form
	const [showNewProject, setShowNewProject] = useState(false);
	const [projName, setProjName] = useState('');
	const [projRepo, setProjRepo] = useState('');
	const [projBranch, setProjBranch] = useState('main');

	// Remote File browser
	const [filePath, setFilePath] = useState('');
	const [fileEntries, setFileEntries] = useState<RemoteFileEntry[]>([]);
	const [openFilePath, setOpenFilePath] = useState<string | null>(null);
	const [openFileContent, setOpenFileContent] = useState('');

	// Live stream state
	const [activeStream, setActiveStream] = useState<{
		channel: 'container-logs' | 'deploy-logs';
		params: Record<string, unknown>;
		title: string;
	} | null>(null);

	const [loadingConsole, setLoadingConsole] = useState(false);

	const selectedServer = servers.find((s) => s.id === selectedServerId) || null;
	const siteMap = new Map(sites.map((s) => [s.id, s.name]));

	const loadServerResources = async (serverId: string) => {
		setLoadingConsole(true);
		try {
			const [cRes, pRes] = await Promise.all([
				client.panelRpc<{ containers: RemoteContainer[] }>(serverId, 'GET', 'containers'),
				client.panelRpc<{ projects: RemoteProject[] }>(serverId, 'GET', 'projects'),
			]);
			setContainers(cRes.containers || []);
			setProjects(pRes.projects || []);
			if (!selectedProjectId && pRes.projects?.[0]) {
				setSelectedProjectId(pRes.projects[0].id);
			}
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to reach Panel server');
		} finally {
			setLoadingConsole(false);
		}
	};

	const loadProjectEnv = async (serverId: string, projectId: string) => {
		if (!projectId) return;
		try {
			const res = await client.panelRpc<{ variables: RemoteEnvVar[] }>(serverId, 'GET', `projects/${projectId}/env`);
			setEnvVars(res.variables || []);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to load env vars');
		}
	};

	const loadProjectFiles = async (serverId: string, projectId: string, dirPath: string) => {
		if (!projectId) return;
		try {
			const res = await client.panelRpc<{ path: string; entries: RemoteFileEntry[] }>(serverId, 'GET', 'files/list', {
				query: { rootId: `project:${projectId}`, path: dirPath },
			});
			setFilePath(res.path || '');
			setFileEntries(res.entries || []);
		} catch (err) {
			showToast('err', err instanceof Error ? err.message : 'Failed to list files');
		}
	};

	useEffect(() => {
		if (selectedServerId) {
			setActiveStream(null);
			setOpenFilePath(null);
			void loadServerResources(selectedServerId);
		}
	}, [selectedServerId]);

	useEffect(() => {
		if (selectedServerId && selectedProjectId) {
			if (consoleTab === 'env') void loadProjectEnv(selectedServerId, selectedProjectId);
			if (consoleTab === 'files') void loadProjectFiles(selectedServerId, selectedProjectId, '');
		}
	}, [selectedServerId, selectedProjectId, consoleTab]);

	if (selectedServer) {
		const target = resolvePanelTarget(selectedServer);
		return (
			<div className="space-y-4">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<div className="flex items-center gap-3">
						<button
							type="button"
							onClick={() => setSelectedServerId(null)}
							className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-(--border)/20 bg-(--background)/60 text-(--text)"
						>
							<ArrowLeft className="h-4 w-4" />
						</button>
						<div>
							<div className="flex items-center gap-2">
								<h2 className="text-lg font-bold text-(--text)">{selectedServer.name}</h2>
								<span
									className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${selectedServer.online ? 'bg-emerald-500/15 text-emerald-400' : 'bg-zinc-500/20 text-zinc-400'}`}
								>
									{selectedServer.online ? 'Online' : 'Offline'}
								</span>
							</div>
							<div className="text-xs font-mono text-(--text-muted)">
								{selectedServer.hostIp || selectedServer.lanIp || selectedServer.hostname} • Panel :{selectedServer.panelPort}
							</div>
						</div>
					</div>
					<div className="flex items-center gap-2">
						{target.directUrl && (
							<a
								href={target.directUrl}
								target="_blank"
								rel="noopener noreferrer"
								className="inline-flex items-center gap-1.5 rounded-xl border border-(--border)/20 bg-(--background)/60 px-3 py-1.5 text-xs font-semibold text-(--text) hover:border-(--accent)/50"
							>
								<ExternalLink className="h-3.5 w-3.5" /> Open Local Panel UI
							</a>
						)}
						<Button size="sm" variant="secondary" onClick={() => void loadServerResources(selectedServer.id)}>
							<RefreshCw className={`h-3.5 w-3.5 ${loadingConsole ? 'animate-spin' : ''}`} /> Refresh
						</Button>
					</div>
				</div>

				{/* Console Tabs */}
				<div className="flex flex-wrap gap-1.5 border-b border-(--border)/15 pb-2">
					{(
						[
							{ id: 'containers', label: `Containers (${containers.length})`, icon: Box },
							{ id: 'projects', label: `Git Projects (${projects.length})`, icon: GitBranch },
							{ id: 'env', label: 'Env Vars', icon: KeyRound },
							{ id: 'files', label: 'File Browser', icon: FolderOpen },
						] as const
					).map((tItem) => {
						const Icon = tItem.icon;
						const active = consoleTab === tItem.id;
						return (
							<button
								key={tItem.id}
								type="button"
								onClick={() => setConsoleTab(tItem.id)}
								className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
									active ? 'bg-(--accent)/20 text-(--accent) border border-(--accent)/40' : 'text-(--text-muted) hover:bg-(--background)/40'
								}`}
							>
								<Icon className="h-3.5 w-3.5" /> {tItem.label}
							</button>
						);
					})}
				</div>

				{activeStream && (
					<RelayLogStreamPanel
						serverId={selectedServer.id}
						channel={activeStream.channel}
						params={activeStream.params}
						relayUrl={relayUrl}
						token={client.getToken()}
						title={activeStream.title}
						onClose={() => setActiveStream(null)}
					/>
				)}

				{consoleTab === 'containers' && (
					<div className="rounded-2xl border border-(--border)/15 bg-(--background)/65 backdrop-blur-xl divide-y divide-(--border)/10">
						{containers.length === 0 ? (
							<div className="p-8 text-center text-xs text-(--text-muted)">No containers reported by this Panel server.</div>
						) : (
							containers.map((c) => {
								const running = c.state === 'running';
								return (
									<div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
										<div className="min-w-0">
											<div className="flex items-center gap-2">
												<span className={`h-2 w-2 rounded-full ${running ? 'bg-emerald-400' : 'bg-zinc-500'}`} />
												<span className="font-semibold text-sm text-(--text)">{c.name}</span>
												<span className="font-mono text-[11px] text-(--text-muted)">{c.shortId}</span>
											</div>
											<div className="font-mono text-xs text-(--text-muted)">
												{c.image} • {c.status}
											</div>
										</div>
										<div className="flex items-center gap-1.5">
											<button
												type="button"
												onClick={() =>
													setActiveStream({
														channel: 'container-logs',
														params: { containerId: c.id, tail: 150 },
														title: `Logs: ${c.name}`,
													})
												}
												className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-(--accent)/40 bg-(--accent)/15 px-2.5 py-1 text-xs font-semibold text-(--accent)"
											>
												<Terminal className="h-3.5 w-3.5" /> Live Logs
											</button>
											<button
												type="button"
												onClick={async () => {
													try {
														await client.panelRpc(selectedServer.id, 'POST', `containers/${c.id}/${running ? 'stop' : 'start'}`);
														showToast('ok', `${c.name}: ${running ? 'stopped' : 'started'}`);
														await loadServerResources(selectedServer.id);
													} catch (err) {
														showToast('err', err instanceof Error ? err.message : 'Action failed');
													}
												}}
												className="p-1.5 rounded-lg border border-(--border)/20 text-(--text) hover:bg-(--accent)/15 cursor-pointer"
												title={running ? 'Stop' : 'Start'}
											>
												{running ? <Square className="h-3.5 w-3.5 text-amber-400" /> : <Play className="h-3.5 w-3.5 text-emerald-400" />}
											</button>
											<button
												type="button"
												onClick={async () => {
													try {
														await client.panelRpc(selectedServer.id, 'POST', `containers/${c.id}/restart`);
														showToast('ok', `${c.name}: restarted`);
														await loadServerResources(selectedServer.id);
													} catch (err) {
														showToast('err', err instanceof Error ? err.message : 'Restart failed');
													}
												}}
												className="p-1.5 rounded-lg border border-(--border)/20 text-(--text) hover:bg-(--accent)/15 cursor-pointer"
												title="Restart"
											>
												<RotateCw className="h-3.5 w-3.5" />
											</button>
										</div>
									</div>
								);
							})
						)}
					</div>
				)}

				{consoleTab === 'projects' && (
					<div className="space-y-3">
						<div className="flex justify-end">
							<Button size="sm" onClick={() => setShowNewProject((v) => !v)}>
								<Plus className="h-3.5 w-3.5" /> New Git Project
							</Button>
						</div>
						{showNewProject && (
							<form
								onSubmit={async (e) => {
									e.preventDefault();
									try {
										const res = await client.panelRpc<{ project: RemoteProject; deployment?: { id: string } }>(selectedServer.id, 'POST', 'projects', {
											body: { name: projName, repoUrl: projRepo, branch: projBranch, deployNow: true },
										});
										setShowNewProject(false);
										setProjName('');
										setProjRepo('');
										showToast('ok', `Created & deploying ${res.project.name}`);
										if (res.deployment) {
											setActiveStream({
												channel: 'deploy-logs',
												params: { deploymentId: res.deployment.id },
												title: `Build: ${res.project.name}`,
											});
										}
										await loadServerResources(selectedServer.id);
									} catch (err) {
										showToast('err', err instanceof Error ? err.message : 'Create failed');
									}
								}}
								className="rounded-2xl border border-(--border)/20 bg-(--background)/75 p-4 grid grid-cols-1 md:grid-cols-3 gap-2.5"
							>
								<input
									required
									value={projName}
									onChange={(e) => setProjName(e.target.value)}
									placeholder="Project name"
									className="rounded-xl border border-(--border)/20 bg-(--foreground)/60 px-3 py-2 text-xs text-(--text)"
								/>
								<input
									required
									value={projRepo}
									onChange={(e) => setProjRepo(e.target.value)}
									placeholder="https://github.com/org/repo.git"
									className="rounded-xl border border-(--border)/20 bg-(--foreground)/60 px-3 py-2 text-xs font-mono text-(--text)"
								/>
								<div className="flex gap-2">
									<input
										value={projBranch}
										onChange={(e) => setProjBranch(e.target.value)}
										placeholder="main"
										className="w-24 rounded-xl border border-(--border)/20 bg-(--foreground)/60 px-3 py-2 text-xs font-mono text-(--text)"
									/>
									<Button type="submit" size="sm">
										Deploy
									</Button>
								</div>
							</form>
						)}
						<div className="grid grid-cols-1 md:grid-cols-2 gap-3">
							{projects.map((p) => (
								<div key={p.id} className="rounded-2xl border border-(--border)/15 bg-(--background)/65 p-4 space-y-2">
									<div className="flex items-center justify-between">
										<span className="font-bold text-sm text-(--text)">{p.name}</span>
										<span className="rounded-full bg-(--accent)/15 px-2.5 py-0.5 text-[11px] font-semibold text-(--accent)">{p.lastDeploymentStatus || 'idle'}</span>
									</div>
									<div className="font-mono text-xs text-(--text-muted) truncate">{p.repoUrl}</div>
									<div className="flex items-center justify-between pt-2 border-t border-(--border)/10">
										<span className="text-[11px] text-(--text-muted)">
											{p.branch} • {p.envCount} env(s)
										</span>
										<div className="flex gap-1.5">
											<button
												type="button"
												onClick={() => {
													setSelectedProjectId(p.id);
													setConsoleTab('env');
												}}
												className="rounded-lg border border-(--border)/20 px-2 py-1 text-[11px] text-(--text) hover:bg-(--accent)/10 cursor-pointer"
											>
												Env
											</button>
											<button
												type="button"
												onClick={() => {
													setSelectedProjectId(p.id);
													setConsoleTab('files');
												}}
												className="rounded-lg border border-(--border)/20 px-2 py-1 text-[11px] text-(--text) hover:bg-(--accent)/10 cursor-pointer"
											>
												Files
											</button>
											<button
												type="button"
												onClick={async () => {
													try {
														const res = await client.panelRpc<{ deployment: { id: string } }>(selectedServer.id, 'POST', `projects/${p.id}/deploy`);
														showToast('ok', `Redeploying ${p.name}...`);
														setActiveStream({
															channel: 'deploy-logs',
															params: { deploymentId: res.deployment.id },
															title: `Deploy: ${p.name}`,
														});
													} catch (err) {
														showToast('err', err instanceof Error ? err.message : 'Deploy failed');
													}
												}}
												className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-(--accent) px-2.5 py-1 text-[11px] font-semibold text-white"
											>
												<Rocket className="h-3 w-3" /> Redeploy
											</button>
										</div>
									</div>
								</div>
							))}
						</div>
					</div>
				)}

				{consoleTab === 'env' && (
					<div className="space-y-3">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<select
								value={selectedProjectId}
								onChange={(e) => setSelectedProjectId(e.target.value)}
								className="rounded-xl border border-(--border)/20 bg-(--background)/80 px-3 py-1.5 text-xs text-(--text)"
							>
								{projects.map((p) => (
									<option key={p.id} value={p.id}>
										Project: {p.name}
									</option>
								))}
							</select>
							<button
								type="button"
								onClick={() => setShowBulkEnv((v) => !v)}
								className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-(--border)/20 bg-(--background)/60 px-3 py-1.5 text-xs text-(--text)"
							>
								<Upload className="h-3.5 w-3.5" /> Import .env
							</button>
						</div>

						{selectedProjectId && (
							<>
								<form
									onSubmit={async (e) => {
										e.preventDefault();
										try {
											const res = await client.panelRpc<{ variables: RemoteEnvVar[] }>(selectedServer.id, 'PUT', `projects/${selectedProjectId}/env`, {
												body: { items: [{ key: envKey.trim(), value: envVal, secret: true, scope: 'both' }] },
											});
											setEnvVars(res.variables);
											setEnvKey('');
											setEnvVal('');
											showToast('ok', `Saved ${envKey.trim()}`);
										} catch (err) {
											showToast('err', err instanceof Error ? err.message : 'Save env failed');
										}
									}}
									className="flex flex-wrap gap-2"
								>
									<input
										required
										value={envKey}
										onChange={(e) => setEnvKey(e.target.value)}
										placeholder="KEY_NAME"
										className="flex-1 min-w-[160px] rounded-xl border border-(--border)/20 bg-(--background)/70 px-3 py-2 text-xs font-mono text-(--text)"
									/>
									<input
										value={envVal}
										onChange={(e) => setEnvVal(e.target.value)}
										placeholder="secret value"
										type="password"
										className="flex-1 min-w-[200px] rounded-xl border border-(--border)/20 bg-(--background)/70 px-3 py-2 text-xs font-mono text-(--text)"
									/>
									<Button type="submit" size="sm">
										Save Env
									</Button>
								</form>

								{showBulkEnv && (
									<div className="space-y-2">
										<textarea
											value={bulkEnv}
											onChange={(e) => setBulkEnv(e.target.value)}
											rows={5}
											placeholder={'Paste .env content here...\nAPI_KEY=secret'}
											className="w-full rounded-xl border border-(--border)/20 bg-(--background)/80 p-3 text-xs font-mono text-(--text)"
										/>
										<Button
											size="sm"
											onClick={async () => {
												try {
													const res = await client.panelRpc<{ imported: number; variables: RemoteEnvVar[] }>(
														selectedServer.id,
														'POST',
														`projects/${selectedProjectId}/env/import`,
														{ body: { content: bulkEnv, defaultSecret: true, defaultScope: 'both' } }
													);
													setEnvVars(res.variables);
													setBulkEnv('');
													setShowBulkEnv(false);
													showToast('ok', `Imported ${res.imported} variable(s)`);
												} catch (err) {
													showToast('err', err instanceof Error ? err.message : 'Import failed');
												}
											}}
										>
											Import Block
										</Button>
									</div>
								)}

								<div className="rounded-2xl border border-(--border)/15 bg-(--background)/65 divide-y divide-(--border)/10">
									{envVars.map((v) => (
										<div key={v.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
											<div className="min-w-0">
												<div className="font-mono font-semibold text-(--text)">{v.key}</div>
												<div className="font-mono text-(--text-muted) truncate">{revealedEnv[v.id] ?? v.value}</div>
											</div>
											<div className="flex gap-1.5">
												{v.secret && (
													<button
														type="button"
														onClick={async () => {
															if (revealedEnv[v.id] !== undefined) {
																setRevealedEnv((prev) => {
																	const n = { ...prev };
																	delete n[v.id];
																	return n;
																});
																return;
															}
															const res = await client.panelRpc<{ variable: RemoteEnvVar }>(
																selectedServer.id,
																'POST',
																`projects/${selectedProjectId}/env/${v.id}/reveal`
															);
															setRevealedEnv((prev) => ({ ...prev, [v.id]: res.variable.value }));
														}}
														className="p-1.5 rounded-lg border border-(--border)/20 text-(--text-muted) hover:text-(--text) cursor-pointer"
													>
														{revealedEnv[v.id] !== undefined ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
													</button>
												)}
												<button
													type="button"
													onClick={async () => {
														await client.panelRpc(selectedServer.id, 'DELETE', `projects/${selectedProjectId}/env/${v.id}`);
														setEnvVars((prev) => prev.filter((item) => item.id !== v.id));
														showToast('ok', `Deleted ${v.key}`);
													}}
													className="p-1.5 rounded-lg border border-(--border)/20 text-(--text-muted) hover:text-rose-400 cursor-pointer"
												>
													<Trash2 className="h-3.5 w-3.5" />
												</button>
											</div>
										</div>
									))}
								</div>
							</>
						)}
					</div>
				)}

				{consoleTab === 'files' && (
					<div className="space-y-3">
						<select
							value={selectedProjectId}
							onChange={(e) => setSelectedProjectId(e.target.value)}
							className="rounded-xl border border-(--border)/20 bg-(--background)/80 px-3 py-1.5 text-xs text-(--text)"
						>
							{projects.map((p) => (
								<option key={p.id} value={p.id}>
									Project: {p.name}
								</option>
							))}
						</select>
						<div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
							<div className="lg:col-span-5 rounded-2xl border border-(--border)/15 bg-(--background)/65 divide-y divide-(--border)/10 max-h-96 overflow-auto">
								{filePath && (
									<button
										type="button"
										onClick={() => void loadProjectFiles(selectedServer.id, selectedProjectId, filePath.split('/').slice(0, -1).join('/'))}
										className="w-full px-3 py-2 text-left text-xs font-mono text-(--text-muted) hover:bg-(--accent)/10 cursor-pointer"
									>
										..
									</button>
								)}
								{fileEntries.map((entry) => (
									<button
										key={entry.path}
										type="button"
										onClick={async () => {
											if (entry.kind === 'directory') {
												void loadProjectFiles(selectedServer.id, selectedProjectId, entry.path);
												return;
											}
											try {
												const res = await client.panelRpc<{ content: string | null; isBinary: boolean }>(selectedServer.id, 'GET', 'files/read', {
													query: { rootId: `project:${selectedProjectId}`, path: entry.path },
												});
												if (res.isBinary) {
													showToast('err', 'Binary file cannot be edited inline');
													return;
												}
												setOpenFilePath(entry.path);
												setOpenFileContent(res.content ?? '');
											} catch (err) {
												showToast('err', err instanceof Error ? err.message : 'Read failed');
											}
										}}
										className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs font-mono text-(--text) hover:bg-(--accent)/10 cursor-pointer"
									>
										{entry.kind === 'directory' ? <Folder className="h-3.5 w-3.5 text-(--accent)" /> : <FileCode2 className="h-3.5 w-3.5 text-(--text-muted)" />}
										<span className="truncate">{entry.name}</span>
									</button>
								))}
							</div>
							<div className="lg:col-span-7 rounded-2xl border border-(--border)/15 bg-[#0b0b10] overflow-hidden flex flex-col">
								{openFilePath ? (
									<>
										<div className="flex items-center justify-between px-3 py-2 border-b border-white/10 text-xs">
											<span className="font-mono text-zinc-200">{openFilePath}</span>
											<Button
												size="sm"
												onClick={async () => {
													try {
														await client.panelRpc(selectedServer.id, 'PUT', 'files/write', {
															body: { rootId: `project:${selectedProjectId}`, path: openFilePath, content: openFileContent },
														});
														showToast('ok', `Saved ${openFilePath}`);
													} catch (err) {
														showToast('err', err instanceof Error ? err.message : 'Save failed');
													}
												}}
											>
												<Save className="h-3.5 w-3.5" /> Save
											</Button>
										</div>
										<textarea
											value={openFileContent}
											onChange={(e) => setOpenFileContent(e.target.value)}
											className="flex-1 min-h-[320px] bg-transparent p-3 font-mono text-xs text-zinc-100 focus:outline-none resize-none"
										/>
									</>
								) : (
									<div className="flex-1 min-h-[320px] flex items-center justify-center text-xs text-zinc-500">Select a file to inspect or edit over Pulse Relay.</div>
								)}
							</div>
						</div>
					</div>
				)}
			</div>
		);
	}

	return (
		<div className="space-y-5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 className="text-lg font-bold text-(--text)">Servers (Xernerx Panel)</h2>
					<p className="text-xs text-(--text-muted)">Manage Docker containers, Git deployments, Vercel-style env vars & files across your connected Panel nodes.</p>
				</div>
				<Button size="sm" variant="secondary" onClick={onRefresh}>
					<RefreshCw className="h-3.5 w-3.5" /> Refresh
				</Button>
			</div>

			{servers.length === 0 ? (
				<div className="rounded-3xl border border-(--border)/15 bg-(--background)/65 backdrop-blur-xl p-8 text-center space-y-3">
					<Server className="h-10 w-10 mx-auto text-(--accent)" />
					<h3 className="text-base font-bold text-(--text)">No Panel servers connected yet</h3>
					<p className="mx-auto max-w-lg text-xs text-(--text-muted)">
						Install <strong>Xernerx Panel</strong> on any Linux server or VPS (automatically installs Pulse Headless on <code>:4050</code> too), open{' '}
						<code>http://&lt;server-ip&gt;:4060</code>, and sign in with your Pulse account under Settings.
					</p>
					<pre className="mx-auto max-w-xl rounded-2xl bg-black/40 border border-white/10 p-3 text-left font-mono text-[11px] text-zinc-300 overflow-x-auto">
						git clone https://github.com/Xernerx/panel.git && sudo bash panel/deploy/install.sh
					</pre>
				</div>
			) : (
				<div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
					{servers.map((srv) => {
						const target = resolvePanelTarget(srv);
						return (
							<div key={srv.id} className="rounded-3xl border border-(--border)/15 bg-(--background)/70 backdrop-blur-xl p-5 flex flex-col justify-between gap-4 shadow-lg">
								<div className="space-y-3">
									<div className="flex items-start justify-between gap-2">
										<div className="flex items-center gap-2.5 min-w-0">
											<div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-(--accent)/15 text-(--accent)">
												<Server className="h-5 w-5" />
											</div>
											<div className="min-w-0">
												<div className="font-bold text-sm text-(--text) truncate">{srv.name}</div>
												<div className="font-mono text-[11px] text-(--text-muted) truncate">
													{srv.hostIp || srv.lanIp || srv.hostname || 'Remote host'} :{srv.panelPort}
												</div>
											</div>
										</div>
										<span
											className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
												srv.online ? 'bg-emerald-500/15 text-emerald-400' : 'bg-zinc-500/20 text-zinc-400'
											}`}
										>
											{srv.online ? 'Online' : 'Offline'}
										</span>
									</div>

									<div className="grid grid-cols-3 gap-2 text-xs">
										<div className="rounded-xl bg-(--foreground)/60 p-2.5">
											<div className="text-[10px] text-(--text-muted) flex items-center gap-1">
												<Box className="h-3 w-3" /> Containers
											</div>
											<div className="font-bold text-(--text) mt-0.5">
												{srv.telemetry?.containersRunning ?? 0}/{srv.telemetry?.containersTotal ?? 0}
											</div>
										</div>
										<div className="rounded-xl bg-(--foreground)/60 p-2.5">
											<div className="text-[10px] text-(--text-muted) flex items-center gap-1">
												<GitBranch className="h-3 w-3" /> Projects
											</div>
											<div className="font-bold text-(--text) mt-0.5">{srv.telemetry?.projectsCount ?? 0}</div>
										</div>
										<div className="rounded-xl bg-(--foreground)/60 p-2.5">
											<div className="text-[10px] text-(--text-muted) flex items-center gap-1">
												<Cpu className="h-3 w-3" /> RAM
											</div>
											<div className="font-bold text-(--text) mt-0.5">{srv.telemetry ? `${Math.round(srv.telemetry.ramPercent)}%` : '—'}</div>
										</div>
									</div>

									<div className="flex flex-wrap items-center gap-2 text-[11px] text-(--text-muted)">
										{srv.siteId && siteMap.get(srv.siteId) && <span className="rounded-full bg-(--accent)/12 px-2 py-0.5 text-(--accent)">{siteMap.get(srv.siteId)}</span>}
										{srv.telemetry?.dockerVersion && (
											<span className="inline-flex items-center gap-1 font-mono">
												<HardDrive className="h-3 w-3" /> Docker {srv.telemetry.dockerVersion}
											</span>
										)}
									</div>
								</div>

								<div className="flex items-center justify-between gap-2 pt-3 border-t border-(--border)/10">
									<Button size="sm" disabled={!srv.online} onClick={() => setSelectedServerId(srv.id)}>
										<Terminal className="h-3.5 w-3.5" /> Open Console
									</Button>
									<div className="flex items-center gap-1.5">
										{target.directUrl && (
											<a
												href={target.directUrl}
												target="_blank"
												rel="noopener noreferrer"
												title="Open direct Panel Web UI"
												className="p-2 rounded-xl border border-(--border)/20 text-(--text-muted) hover:text-(--accent)"
											>
												<ExternalLink className="h-3.5 w-3.5" />
											</a>
										)}
										<button
											type="button"
											onClick={() => onDeleteServer(srv)}
											title="Remove server"
											className="p-2 rounded-xl border border-(--border)/20 text-(--text-muted) hover:text-rose-400 cursor-pointer"
										>
											<Trash2 className="h-3.5 w-3.5" />
										</button>
									</div>
								</div>
							</div>
						);
					})}
				</div>
			)}
		</div>
	);
}
