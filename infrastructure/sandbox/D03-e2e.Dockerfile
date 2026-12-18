FROM maven:3.9.9-eclipse-temurin-21
WORKDIR /build
COPY services/document-service/pom.xml ./
RUN mvn -B dependency:go-offline
RUN mvn -B dependency:get -Dartifact=org.apache.maven.surefire:surefire-junit-platform:3.5.6
RUN mvn -B dependency:get -Dartifact=org.junit.platform:junit-platform-launcher:1.12.2
COPY services/document-service/src ./src
RUN mvn -B -DskipTests test-compile
CMD ["mvn", "-B", "-Dtest=GatewayUploadExtractionIT", "test"]
