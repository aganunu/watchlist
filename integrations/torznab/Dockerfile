FROM python:3.13.18-slim-bookworm
WORKDIR /app
COPY bridge.py archive_provider.py /app/
USER 65532:65532
EXPOSE 8080
CMD ["python", "-B", "/app/bridge.py", "--managed"]
