{{- define "mapx.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "mapx.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{- define "mapx.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "mapx.labels" -}}
helm.sh/chart: {{ include "mapx.chart" . }}
app.kubernetes.io/part-of: {{ include "mapx.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{- define "mapx.selectorLabels" -}}
app.kubernetes.io/name: {{ include "mapx.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end }}

{{- define "mapx.secretName" -}}
{{- printf "%s-secrets" (include "mapx.fullname" .) }}
{{- end }}

{{- define "mapx.searchUrl" -}}
{{- if .Values.search.enabled -}}
http://{{ include "mapx.fullname" . }}-search:{{ .Values.search.service.port }}
{{- else -}}
{{ .Values.search.externalUrl }}
{{- end -}}
{{- end }}

{{- define "mapx.s3Endpoint" -}}
{{- if .Values.s3.enabled -}}
http://{{ include "mapx.fullname" . }}-s3:{{ .Values.s3.service.port }}
{{- else -}}
{{ .Values.s3.externalEndpoint }}
{{- end -}}
{{- end }}

{{- define "mapx.smtpUrl" -}}
{{- if .Values.mail.enabled -}}
smtp://{{ include "mapx.fullname" . }}-mail:{{ .Values.mail.service.smtpPort }}
{{- else -}}
{{ .Values.mail.externalSmtpUrl }}
{{- end -}}
{{- end }}

{{- define "mapx.appUrl" -}}
{{- if .Values.api.env.appUrl -}}
{{ .Values.api.env.appUrl }}
{{- else if and .Values.ingress.enabled .Values.ingress.hosts.app -}}
{{- $scheme := ternary "https" "http" (or (gt (len .Values.ingress.tls) 0) (eq (toString .Values.api.env.cookieSecure) "1")) -}}
{{ printf "%s://%s" $scheme .Values.ingress.hosts.app }}
{{- end -}}
{{- end }}
