FROM python:3.13.18-slim-bookworm@sha256:f0fa218d5b06f9b9235024fa061cde2cb141f726de52134471053d2d9b5324a3
WORKDIR /app
COPY bridge.py archive_provider.py /app/
USER 65532:65532
EXPOSE 8080
CMD ["python", "-B", "/app/bridge.py", "--managed"]
