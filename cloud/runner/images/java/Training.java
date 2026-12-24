// The program javac compiles once at image build time to train its AOT cache (java/Dockerfile). It touches the common
// parts of the language a learner's program uses: generics, lambdas, streams, records, switch, text blocks, var, I/O.
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Scanner;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

public class Training {
    record Point(int x, int y) {
        double length() { return Math.sqrt(x * x + y * y); }
    }

    sealed interface Shape permits Circle, Square {}
    record Circle(double r) implements Shape {}
    record Square(double side) implements Shape {}

    enum Color { RED, GREEN, BLUE }

    static double area(Shape s) {
        return switch (s) {
            case Circle c -> Math.PI * c.r() * c.r();
            case Square q -> q.side() * q.side();
        };
    }

    static <T extends Comparable<T>> T max(List<T> xs) {
        T best = xs.get(0);
        for (T x : xs) if (x.compareTo(best) > 0) best = x;
        return best;
    }

    public static void main(String[] args) throws IOException {
        var points = new ArrayList<Point>();
        for (int i = 0; i < 10; i++) points.add(new Point(i, i * 2));
        Map<Boolean, List<Point>> parts = points.stream().collect(Collectors.partitioningBy(p -> p.x() % 2 == 0));
        Map<String, Integer> counts = new HashMap<>();
        for (String w : "a b a c b a".split(" ")) counts.merge(w, 1, Integer::sum);
        Function<Integer, Integer> sq = x -> x * x;
        int sum = IntStream.rangeClosed(1, 100).map(sq::apply).sum();
        Optional<Point> far = points.stream().max(Comparator.comparingDouble(Point::length));
        String text = """
            %s %d %.2f
            """.formatted(Color.GREEN, sum, area(new Circle(1)));
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(System.in))) {
            String line;
            while ((line = r.readLine()) != null) sb.append(line).append('\n');
        }
        Scanner sc = new Scanner(sb.toString());
        while (sc.hasNextInt()) sum += sc.nextInt();
        long[] arr = new long[5];
        try {
            arr[sum % 5] = Long.parseLong("42");
        } catch (NumberFormatException | ArrayIndexOutOfBoundsException e) {
            System.err.println(e.getMessage());
        }
        System.out.println(parts + " " + counts + " " + far.orElseThrow() + " " + text + max(List.of(3, 1, 2)) + arr[0]);
    }
}
