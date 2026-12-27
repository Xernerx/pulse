/** @format */

import React from 'react';
import { Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AlertTriangle, ArrowRight, ExternalLink, Globe, Network } from 'lucide-react-native';
import { FONTS, RADII } from '../../theme/tokens';
import { useXernerxTheme } from '../../theme/ThemeProvider';
import type { RemoteDomainEntry, RemotePanelHostEntry, RemotePortEntry } from './types';

interface ServerDomainsTabProps {
	panelHost: RemotePanelHostEntry | null;
	domains: RemoteDomainEntry[];
	ports: RemotePortEntry[];
	showToast: (type: 'ok' | 'err' | 'pending', text: string) => void;
}

export function ServerDomainsTab({ panelHost, domains, ports, showToast }: ServerDomainsTabProps) {
	const { palette } = useXernerxTheme();
	const totalDomains = domains.length + (panelHost ? 1 : 0);

	const openOrShare = (label: string, url?: string) => {
		void Haptics.selectionAsync().catch(() => {});
		if (url) {
			void Linking.openURL(url).catch(() => showToast('err', `Kon ${url} niet openen`));
		} else {
			void Share.share({ message: label }).catch(() => {});
		}
	};

	return (
		<View>
			{/* Active Domains Card: domain → :port/proto → service */}
			<View style={[styles.card, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
				<View style={styles.cardHeader}>
					<View style={{ flex: 1 }}>
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
							<Globe size={15} color={palette.accentReadable} strokeWidth={2.2} />
							<Text style={[styles.cardTitle, { color: palette.text }]}>Active Domains</Text>
						</View>
						<Text style={[styles.cardSub, { color: palette.textMuted }]}>domain → :port → service</Text>
					</View>
					<View style={[styles.countPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.countText, { color: palette.text, fontFamily: FONTS.mono }]}>{totalDomains}</Text>
					</View>
				</View>

				{totalDomains === 0 ? (
					<Text style={[styles.emptyText, { color: palette.textMuted }]}>Geen publieke domeinen geconfigureerd op deze server.</Text>
				) : (
					<View style={styles.list}>
						{panelHost && (
							<Pressable
								onPress={() => openOrShare(panelHost.hostname, `https://${panelHost.hostname}`)}
								style={[styles.row, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}
							>
								<View style={styles.chainRow}>
									<View style={[styles.dot, { backgroundColor: panelHost.mode === 'external' ? palette.accentOrange : palette.accentGreen }]} />
									<Text numberOfLines={1} style={[styles.domainText, { color: palette.text, fontFamily: FONTS.mono }]}>
										{panelHost.hostname}
									</Text>
									<ExternalLink size={12} color={palette.accentReadable} strokeWidth={2.2} />
								</View>
								<View style={styles.routeLine}>
									<Text style={[styles.portText, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>:{panelHost.port}/tcp</Text>
									<ArrowRight size={11} color={palette.textMuted} strokeWidth={2} />
									<Text numberOfLines={1} style={[styles.serviceText, { color: palette.text }]}>
										Xernerx Panel UI
									</Text>
									<Text style={[styles.modeTag, { color: palette.textMuted }]}>{panelHost.mode === 'external' ? 'PROXY' : 'TUNNEL'}</Text>
								</View>
							</Pressable>
						)}

						{domains.map((d) => {
							const isDns = d.mode === 'dns';
							const targetPort = isDns ? d.hostPort || d.containerPort : d.containerPort;
							const href = isDns ? undefined : `https://${d.hostname}${d.pathPrefix || ''}`;
							const displayAddr = isDns ? (d.srv ? d.hostname : `${d.hostname}:${targetPort}`) : `${d.hostname}${d.pathPrefix || ''}`;
							const dotColor = !d.enabled ? palette.textMuted : d.status === 'active' ? palette.accentGreen : d.status === 'error' ? palette.accentRed : palette.accentOrange;

							return (
								<Pressable key={d.id} onPress={() => openOrShare(displayAddr, href)} style={[styles.row, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
									<View style={styles.chainRow}>
										<View style={[styles.dot, { backgroundColor: dotColor }]} />
										<Text numberOfLines={1} style={[styles.domainText, { color: palette.text, fontFamily: FONTS.mono }]}>
											{displayAddr}
										</Text>
										{isDns ? (
											<Text style={[styles.extMark, { color: palette.accentReadable }]}>DNS</Text>
										) : (
											<ExternalLink size={12} color={palette.accentReadable} strokeWidth={2.2} />
										)}
									</View>
									<View style={styles.routeLine}>
										<Text style={[styles.portText, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>
											:{targetPort}/{d.protocol}
										</Text>
										<ArrowRight size={11} color={palette.textMuted} strokeWidth={2} />
										<Text numberOfLines={1} style={[styles.serviceText, { color: palette.text }]}>
											{d.projectName ? `${d.projectName} / ` : ''}
											{d.serviceName || d.serviceId}
										</Text>
									</View>
								</Pressable>
							);
						})}
					</View>
				)}
			</View>

			{/* Used Ports Card */}
			<View style={[styles.card, { backgroundColor: palette.cardSurface, borderColor: palette.borderSubtle }]}>
				<View style={styles.cardHeader}>
					<View style={{ flex: 1 }}>
						<View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
							<Network size={15} color={palette.accentReadable} strokeWidth={2.2} />
							<Text style={[styles.cardTitle, { color: palette.text }]}>Used Ports</Text>
						</View>
						<Text style={[styles.cardSub, { color: palette.textMuted }]}>Gealloceerde hostpoorten op deze server</Text>
					</View>
					<View style={[styles.countPill, { backgroundColor: palette.wellSurface, borderColor: palette.borderSubtle }]}>
						<Text style={[styles.countText, { color: palette.text, fontFamily: FONTS.mono }]}>{ports.length}</Text>
					</View>
				</View>

				{ports.length === 0 ? (
					<Text style={[styles.emptyText, { color: palette.textMuted }]}>Geen poorten gevonden.</Text>
				) : (
					<View style={styles.list}>
						{ports.map((p, idx) => {
							let matchedHost: string | null = null;
							let matchedHref: string | undefined;
							if (p.kind === 'system' && panelHost && p.hostPort === panelHost.port) {
								matchedHost = panelHost.hostname;
								matchedHref = `https://${panelHost.hostname}`;
							} else if (p.kind === 'service' && p.serviceId) {
								const match = domains.find(
									(d) =>
										d.serviceId === p.serviceId &&
										(d.mode === 'dns' ? (d.hostPort || d.containerPort) === p.hostPort : d.containerPort === p.containerPort || d.hostPort === p.hostPort)
								);
								if (match) {
									matchedHost = match.hostname;
									if (match.mode !== 'dns') matchedHref = `https://${match.hostname}${match.pathPrefix || ''}`;
								}
							}

							return (
								<Pressable
									key={`${p.hostPort}-${p.protocol}-${p.serviceId || p.label}-${idx}`}
									disabled={!matchedHost}
									onPress={() => {
										if (matchedHost) openOrShare(matchedHost, matchedHref);
									}}
									style={[styles.row, { backgroundColor: palette.wellSurface, borderColor: p.conflict ? palette.accentOrange : palette.borderSubtle }]}
								>
									<View style={styles.routeLine}>
										<Text numberOfLines={1} style={[styles.portDomain, { color: matchedHost ? palette.text : palette.textMuted, fontFamily: FONTS.mono }]}>
											{matchedHost || 'local'}
										</Text>
										<ArrowRight size={11} color={palette.textMuted} strokeWidth={2} />
										<Text style={[styles.portText, { color: palette.accentReadable, fontFamily: FONTS.mono }]}>
											:{p.hostPort}/{p.protocol}
										</Text>
										<ArrowRight size={11} color={palette.textMuted} strokeWidth={2} />
										<Text numberOfLines={1} style={[styles.serviceText, { color: palette.text }]}>
											{p.label}
										</Text>
									</View>
									{p.conflict && (
										<View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
											<AlertTriangle size={11} color={palette.accentOrange} strokeWidth={2.2} />
											<Text style={[styles.conflictTag, { color: palette.accentOrange, marginTop: 0 }]}>Port conflict</Text>
										</View>
									)}
								</Pressable>
							);
						})}
					</View>
				)}
			</View>
		</View>
	);
}

const styles = StyleSheet.create({
	card: { borderRadius: RADII.card, borderWidth: 1, padding: 14, marginBottom: 12 },
	cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 },
	cardTitle: { fontSize: 15, fontWeight: '800' },
	cardSub: { fontSize: 11, marginTop: 2 },
	countPill: { borderRadius: RADII.pill, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 3 },
	countText: { fontSize: 11, fontWeight: '800' },
	emptyText: { fontSize: 12, paddingVertical: 8 },
	list: { gap: 8 },
	row: { borderRadius: 14, borderWidth: 1, padding: 11 },
	chainRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
	dot: { width: 8, height: 8, borderRadius: 99 },
	domainText: { fontSize: 12, fontWeight: '800', flex: 1 },
	extMark: { fontSize: 11, fontWeight: '800' },
	routeLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 5, flexWrap: 'wrap' },
	portDomain: { fontSize: 11, fontWeight: '700', maxWidth: 130 },
	portText: { fontSize: 11, fontWeight: '800' },
	arrow: { fontSize: 11, fontWeight: '700' },
	serviceText: { fontSize: 11, fontWeight: '700', flexShrink: 1 },
	modeTag: { fontSize: 9, fontWeight: '800', letterSpacing: 0.5, marginLeft: 'auto' },
	conflictTag: { fontSize: 10, fontWeight: '800', marginTop: 4 },
});
